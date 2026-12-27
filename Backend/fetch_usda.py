import csv
import os
import time

import requests
from dotenv import load_dotenv

load_dotenv()
API_KEY = os.environ["USDA_API_KEY"]
URL = "https://api.nal.usda.gov/fdc/v1/foods/search"

# Indian dishes: USDA covers them poorly, so fill these in by hand
SKIP = {
    "biryani", "chai", "chapati", "chole_bhature", "dabeli", "dal", "dhokla",
    "dosa", "idli", "jalebi", "kathi_rolls", "kofta", "kulfi", "momos", "naan",
    "pakoda", "pani_puri", "panner_butter_masala", "pav_bhaji", "vadapav",
}

# Better search words for dishes whose USDA name is different
QUERY_OVERRIDES = {
    "cup_cakes": "cupcake",
    "donuts": "doughnut",
    "omelette": "omelet",
    "hot_dog": "frankfurter sandwich",
    "spaghetti_bolognese": "spaghetti with meat sauce",
    "grilled_cheese_sandwich": "cheese sandwich grilled",
}


def find_food(query):
    # try prepared-food entries first, then the Standard Reference entries
    for data_type in ["Survey (FNDDS)", "SR Legacy"]:
        response = requests.post(
            URL,
            params={"api_key": API_KEY},
            json={"query": query, "dataType": [data_type], "pageSize": 1},
            timeout=30,
        )
        response.raise_for_status()
        foods = response.json().get("foods", [])
        if foods:
            return foods[0], data_type
    return None, None


def nutrient(food, name, unit):
    for n in food.get("foodNutrients", []):
        if n.get("nutrientName") == name and n.get("unitName") == unit:
            return n.get("value")
    return None


with open("dishes.csv", newline="", encoding="utf-8-sig") as f:
    rows = list(csv.DictReader(f))

fieldnames = [
    "name", "display_name", "serving_description",
    "calories_kcal", "protein_g", "source", "matched_food", "review",
]

filled = 0
for row in rows:
    row["matched_food"] = ""
    row["review"] = ""
    if row["calories_kcal"].strip() or row["name"] in SKIP:
        continue  # already filled by you, or an Indian dish to do by hand

    query = QUERY_OVERRIDES.get(row["name"], row["display_name"])
    try:
        food, data_type = find_food(query)
    except requests.RequestException as err:
        print("Request failed for", row["name"], "-", err)
        continue
    if food is None:
        print("No match for", row["name"])
        continue

    kcal = nutrient(food, "Energy", "KCAL")
    protein = nutrient(food, "Protein", "G")
    if kcal is None or protein is None:
        print("Missing nutrients for", row["name"])
        continue

    row["serving_description"] = "100 g"
    row["calories_kcal"] = kcal
    row["protein_g"] = protein
    row["source"] = f"USDA FoodData Central ({data_type}) FDC ID {food['fdcId']}"
    row["matched_food"] = food["description"]
    row["review"] = "CHECK"
    filled += 1
    print(row["name"], "->", food["description"], kcal, "kcal")
    time.sleep(0.3)

with open("dishes_auto.csv", "w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=fieldnames)
    writer.writeheader()
    writer.writerows(rows)

print("Filled", filled, "dishes. Now review dishes_auto.csv")