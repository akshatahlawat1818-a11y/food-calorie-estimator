import io
import os
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from bson.errors import InvalidId
import torch
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field
from pymongo import MongoClient
from torch import nn
from torchvision import models

app = FastAPI()

# Lets the React page talk to this server
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- MongoDB ----------
load_dotenv()
client = MongoClient(os.environ["MONGODB_URI"], tz_aware=True)
db = client["food_calorie"]
dishes = db["dishes"]   # nutrition table
meals = db["meals"]     # history of meals the user logged

IST = timezone(timedelta(hours=5, minutes=30))   # India time, used to decide what "today" means

# ---------- Model (loaded once, when the server starts) ----------
checkpoint = torch.load("food_model.pth", map_location="cpu")
classes = checkpoint["classes"]

model = models.efficientnet_b0(weights=None)
model.classifier[1] = nn.Linear(model.classifier[1].in_features, len(classes))
model.load_state_dict(checkpoint["state"])
model.eval()

# The same photo preparation used in training
prep = models.EfficientNet_B0_Weights.DEFAULT.transforms()


# ---------- Route 1: guess the dish from a photo ----------
@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    data = await file.read()
    try:
        image = Image.open(io.BytesIO(data)).convert("RGB")
    except UnidentifiedImageError:
        raise HTTPException(status_code=400, detail="Please upload an image file.")

    x = prep(image).unsqueeze(0)  # make a batch of 1 photo
    with torch.no_grad():
        probs = model(x).softmax(dim=1)[0]  # scores -> percentages

    top = probs.topk(3)
    results = []
    for p, i in zip(top.values, top.indices):
        name = classes[i]
        results.append(
            {
                "dish": name,
                "confidence": round(p.item(), 4),
                "nutrition": dishes.find_one({"name": name}, {"_id": 0}),  # None if not found
            }
        )
    return {"predictions": results}


# ---------- Route 2: look up one dish ----------
@app.get("/dishes/{name}")
def get_dish(name: str):
    dish = dishes.find_one({"name": name}, {"_id": 0})
    if dish is None:
        raise HTTPException(status_code=404, detail="Dish not found.")
    return dish


# ---------- Route 3: save a meal ----------
class MealIn(BaseModel):
    dish: str
    servings: float = Field(default=1, gt=0, le=20)


@app.post("/meals")
def add_meal(meal: MealIn):
    dish = dishes.find_one({"name": meal.dish}, {"_id": 0})
    if dish is None:
        raise HTTPException(status_code=404, detail="Dish not found.")
    if dish["calories_kcal"] is None or dish["protein_g"] is None:
        raise HTTPException(status_code=400, detail="Nutrition for this dish is not available yet.")

    doc = {
        "dish": dish["name"],
        "display_name": dish["display_name"],
        "servings": meal.servings,
        "calories_kcal": round(dish["calories_kcal"] * meal.servings, 1),
        "protein_g": round(dish["protein_g"] * meal.servings, 1),
        "eaten_at": datetime.now(timezone.utc),
    }
    result = meals.insert_one(doc)
    return {
        "id": str(result.inserted_id),
        "dish": doc["display_name"],
        "calories_kcal": doc["calories_kcal"],
        "protein_g": doc["protein_g"],
    }


# ---------- Route 4: today's meals and totals ----------
@app.get("/meals/today")
def meals_today():
    start = datetime.now(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + timedelta(days=1)

    items = []
    total_calories = 0.0
    total_protein = 0.0
    for m in meals.find({"eaten_at": {"$gte": start, "$lt": end}}).sort("eaten_at", 1):
        items.append(
            {
                "id": str(m["_id"]),
                "dish": m["display_name"],
                "servings": m["servings"],
                "calories_kcal": m["calories_kcal"],
                "protein_g": m["protein_g"],
                "eaten_at": m["eaten_at"].astimezone(IST).isoformat(),
            }
        )
        total_calories += m["calories_kcal"]
        total_protein += m["protein_g"]

    return {
        "meals": items,
        "total_calories_kcal": round(total_calories, 1),
        "total_protein_g": round(total_protein, 1),
    }
# ---------- Route 5: delete a meal ----------
@app.delete("/meals/{meal_id}")
def delete_meal(meal_id: str):
    try:
        oid = ObjectId(meal_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid meal id.")
    result = meals.delete_one({"_id": oid})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Meal not found.")
    return {"deleted": meal_id}
# ---------- Route 6: most logged dishes ----------
@app.get("/meals/frequent")
def frequent_meals():
    pipeline = [
        {"$group": {"_id": "$dish", "count": {"$sum": 1}}},   # count meals per dish
        {"$sort": {"count": -1}},                              # most logged first
        {"$limit": 10},
    ]
    results = []
    for row in meals.aggregate(pipeline):
        dish = dishes.find_one({"name": row["_id"]}, {"_id": 0})
        if dish is None or dish["calories_kcal"] is None or dish["protein_g"] is None:
            continue   # skip dishes that can't be logged
        results.append(
            {
                "name": dish["name"],
                "display_name": dish["display_name"],
                "serving_description": dish["serving_description"],
                "calories_kcal": dish["calories_kcal"],
                "times_logged": row["count"],
            }
        )
        if len(results) == 5:
            break
    return {"dishes": results}