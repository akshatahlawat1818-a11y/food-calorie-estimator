import csv

with open("dishes_auto.csv", newline="", encoding="utf-8") as f:
    for row in csv.DictReader(f):
        if row["review"] == "CHECK":
            print(row["name"], "|", row["matched_food"], "|", row["calories_kcal"], "kcal |", row["protein_g"], "g protein")