import io
import os
import re
from datetime import date as Date
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import torch
from bson import ObjectId
from bson.errors import InvalidId
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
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

# ---------- Time helpers (everything uses India time) ----------
IST = timezone(timedelta(hours=5, minutes=30))   # India has no daylight saving, so a fixed offset is enough
MealType = Literal["breakfast", "lunch", "snack", "dinner"]


def day_bounds(day: Date):
    # midnight to midnight in India time
    start = datetime(day.year, day.month, day.day, tzinfo=IST)
    return start, start + timedelta(days=1)


def meal_type_for(hour: int) -> str:
    # a simple guess from the hour; the user can change it
    if 5 <= hour < 11:
        return "breakfast"
    if 11 <= hour < 16:
        return "lunch"
    if 16 <= hour < 19:
        return "snack"
    return "dinner"


def serialize_meal(m):
    return {
        "id": str(m["_id"]),
        "dish": m["display_name"],
        "servings": m["servings"],
        "calories_kcal": m["calories_kcal"],
        "protein_g": m["protein_g"],
        "meal_type": m.get("meal_type"),   # older meals have no type
        "eaten_at": m["eaten_at"].astimezone(IST).isoformat(),
    }


def day_summary(day: Date):
    start, end = day_bounds(day)
    items = []
    total_cal = 0.0
    total_pro = 0.0
    for m in meals.find({"eaten_at": {"$gte": start, "$lt": end}}).sort("eaten_at", 1):
        items.append(serialize_meal(m))
        total_cal += m["calories_kcal"]
        total_pro += m["protein_g"]
    return {
        "date": day.isoformat(),
        "meals": items,
        "total_calories_kcal": round(total_cal, 1),
        "total_protein_g": round(total_pro, 1),
    }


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


# ---------- Route 3: search dishes by name ----------
@app.get("/search/dishes")
def search_dishes(q: str = Query(..., min_length=1, max_length=50)):
    pattern = re.escape(q.strip())
    cursor = dishes.find(
        {
            "display_name": {"$regex": pattern, "$options": "i"},
            "calories_kcal": {"$ne": None},
            "protein_g": {"$ne": None},
        },
        {"_id": 0},
    ).limit(8)
    return {"dishes": list(cursor)}


# ---------- Route 4: save a meal ----------
class MealIn(BaseModel):
    dish: str
    servings: float = Field(default=1, gt=0, le=20)
    meal_type: Optional[MealType] = None


@app.post("/meals")
def add_meal(meal: MealIn):
    dish = dishes.find_one({"name": meal.dish}, {"_id": 0})
    if dish is None:
        raise HTTPException(status_code=404, detail="Dish not found.")
    if dish["calories_kcal"] is None or dish["protein_g"] is None:
        raise HTTPException(status_code=400, detail="Nutrition for this dish is not available yet.")

    now = datetime.now(timezone.utc)
    doc = {
        "dish": dish["name"],
        "display_name": dish["display_name"],
        "servings": meal.servings,
        "calories_kcal": round(dish["calories_kcal"] * meal.servings, 1),
        "protein_g": round(dish["protein_g"] * meal.servings, 1),
        "meal_type": meal.meal_type or meal_type_for(now.astimezone(IST).hour),
        "eaten_at": now,
    }
    result = meals.insert_one(doc)
    return {
        "id": str(result.inserted_id),
        "dish": doc["display_name"],
        "calories_kcal": doc["calories_kcal"],
        "protein_g": doc["protein_g"],
        "meal_type": doc["meal_type"],
    }


# ---------- Route 5: one day's meals and totals ----------
@app.get("/meals/day")
def meals_for_day(date: Date):
    return day_summary(date)


# ---------- Route 6: today (kept so the old page still works) ----------
@app.get("/meals/today")
def meals_today():
    return day_summary(datetime.now(IST).date())


# ---------- Route 7: daily totals for the last N days (for the chart) ----------
@app.get("/meals/range")
def meals_range(end: Date, days: int = Query(7, ge=1, le=31)):
    first = end - timedelta(days=days - 1)
    start, _ = day_bounds(first)
    _, stop = day_bounds(end)

    totals = {first + timedelta(days=i): [0.0, 0.0] for i in range(days)}   # zero-filled days
    for m in meals.find({"eaten_at": {"$gte": start, "$lt": stop}}):
        d = m["eaten_at"].astimezone(IST).date()
        if d in totals:
            totals[d][0] += m["calories_kcal"]
            totals[d][1] += m["protein_g"]

    return {
        "days": [
            {"date": d.isoformat(), "calories_kcal": round(v[0], 1), "protein_g": round(v[1], 1)}
            for d, v in totals.items()
        ]
    }


# ---------- Route 8: most logged dishes ----------
@app.get("/meals/frequent")
def frequent_meals():
    pipeline = [
        {"$group": {"_id": "$dish", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10},
    ]
    results = []
    for row in meals.aggregate(pipeline):
        dish = dishes.find_one({"name": row["_id"]}, {"_id": 0})
        if dish is None or dish["calories_kcal"] is None or dish["protein_g"] is None:
            continue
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


# ---------- Route 9: delete a meal ----------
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


# ---------- Route 10: change servings and/or meal type ----------
class MealUpdate(BaseModel):
    servings: Optional[float] = Field(default=None, gt=0, le=20)
    meal_type: Optional[MealType] = None


@app.patch("/meals/{meal_id}")
def update_meal(meal_id: str, update: MealUpdate):
    if update.servings is None and update.meal_type is None:
        raise HTTPException(status_code=400, detail="Nothing to update.")
    try:
        oid = ObjectId(meal_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid meal id.")
    meal = meals.find_one({"_id": oid})
    if meal is None:
        raise HTTPException(status_code=404, detail="Meal not found.")

    changes = {}
    if update.servings is not None:
        # rescale from this meal's own saved values, so old history never shifts
        kcal_per_serving = meal["calories_kcal"] / meal["servings"]
        protein_per_serving = meal["protein_g"] / meal["servings"]
        changes["servings"] = update.servings
        changes["calories_kcal"] = round(kcal_per_serving * update.servings, 1)
        changes["protein_g"] = round(protein_per_serving * update.servings, 1)
    if update.meal_type is not None:
        changes["meal_type"] = update.meal_type

    meals.update_one({"_id": oid}, {"$set": changes})
    return {"id": meal_id, **changes}