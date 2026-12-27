import os

import torch
from PIL import Image
from torch import nn
from torchvision import models

checkpoint = torch.load("food_model.pth", map_location="cpu")
classes = checkpoint["classes"]

model = models.efficientnet_b0(weights=None)
model.classifier[1] = nn.Linear(model.classifier[1].in_features, len(classes))
model.load_state_dict(checkpoint["state"])
model.eval()
prep = models.EfficientNet_B0_Weights.DEFAULT.transforms()

records = []  # (true dish, first guess, confidence, right dish in top 3?)
for dish in sorted(os.listdir("test_photos")):
    folder = os.path.join("test_photos", dish)
    if not os.path.isdir(folder):
        continue
    if dish not in classes:
        print("Unknown dish folder (name must match the model):", dish)
        continue
    for file in sorted(os.listdir(folder)):
        try:
            image = Image.open(os.path.join(folder, file)).convert("RGB")
        except Exception:
            print("Skipping", file)
            continue
        with torch.no_grad():
            probs = model(prep(image).unsqueeze(0)).softmax(dim=1)[0]
        best = probs.topk(3)
        guesses = [classes[i] for i in best.indices]
        confs = [round(v.item() * 100) for v in best.values]
        records.append((dish, guesses[0], best.values[0].item(), dish in guesses))
        shown = ", ".join(f"{g} {c}%" for g, c in zip(guesses, confs))
        print(f"{dish}/{file}: {shown}", "" if guesses[0] == dish else "  <-- wrong")

total = len(records)
if total == 0:
    print("No photos found in test_photos")
else:
    top1 = sum(1 for d, g, c, t3 in records if g == d)
    top3 = sum(1 for d, g, c, t3 in records if t3)
    print(f"\nPhotos: {total}")
    print(f"First guess correct: {top1}/{total} = {top1 / total:.0%}")
    print(f"Right dish in top 3: {top3}/{total} = {top3 / total:.0%}")

    wrong = [r for r in records if r[1] != r[0]]
    right = [r for r in records if r[1] == r[0]]
    print("\nIf the app says 'not sure' below a cut-off:")
    for cutoff in [0.5, 0.6, 0.7, 0.8, 0.9]:
        caught = sum(1 for r in wrong if r[2] < cutoff)
        flagged_right = sum(1 for r in right if r[2] < cutoff)
        print(f"  {cutoff:.0%}: warns on {caught}/{len(wrong)} wrong guesses, "
              f"and on {flagged_right}/{len(right)} right guesses")