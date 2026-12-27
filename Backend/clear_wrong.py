import csv

CLEAR = {
    "baby_back_ribs", "beef_carpaccio", "beet_salad", "caprese_salad",
    "cheese_plate", "cup_cakes", "fish_and_chips", "frozen_yogurt", "hot_dog",
    "ice_cream", "lobster_roll_sandwich", "omelette", "oysters", "pancakes",
    "prime_rib", "seaweed_salad", "shrimp_and_grits", "spaghetti_bolognese",
    "spaghetti_carbonara", "spring_rolls", "tacos", "tuna_tartare",
    "caesar_salad", "greek_salad",
}
COLUMNS = ["serving_description", "calories_kcal", "protein_g", "source", "matched_food", "review"]

with open("dishes_auto.csv", newline="", encoding="utf-8") as f:
    reader = csv.DictReader(f)
    fieldnames = reader.fieldnames
    rows = list(reader)

cleared = 0
for row in rows:
    if row["name"] in CLEAR:
        for col in COLUMNS:
            row[col] = ""
        cleared += 1

with open("dishes_clean.csv", "w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=fieldnames)
    writer.writeheader()
    writer.writerows(rows)

print("Cleared", cleared, "rows. Saved dishes_clean.csv")