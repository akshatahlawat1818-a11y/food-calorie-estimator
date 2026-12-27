import csv
import torch

checkpoint = torch.load("food_model.pth", map_location="cpu")
classes = checkpoint["classes"]

with open("dishes.csv", "w", newline="", encoding="utf-8") as f:
    writer = csv.writer(f)
    writer.writerow(["name", "display_name", "serving_description", "calories_kcal", "protein_g", "source"])
    for name in classes:
        writer.writerow([name, name.replace("_", " ").title(), "", "", "", ""])

print("Wrote", len(classes), "rows to dishes.csv")