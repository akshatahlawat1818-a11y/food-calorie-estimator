import csv
import os
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()
client = MongoClient(os.environ["MONGODB_URI"])
db = client["food_calorie"]
dishes = db["dishes"]
dishes.create_index("name", unique=True)


def to_number(text):
    text = text.strip()
    return float(text) if text else None


count = 0
with open("dishes_clean.csv", newline="", encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        doc = {
            "name": row["name"],
            "display_name": row["display_name"],
            "serving_description": row["serving_description"].strip(),
            "calories_kcal": to_number(row["calories_kcal"]),
            "protein_g": to_number(row["protein_g"]),
            "source": row["source"].strip(),
        }
        dishes.replace_one({"name": doc["name"]}, doc, upsert=True)
        count += 1

print("Loaded", count, "dishes into MongoDB")