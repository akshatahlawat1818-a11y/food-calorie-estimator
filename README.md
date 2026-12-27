# Food Calorie Estimator

Upload a photo of a meal. A fine-tuned image model guesses the dish, the app shows estimated calories and protein from a nutrition table, and you can log meals to see a daily total.

![screenshot](screenshot.png)

## How it works

React frontend -> FastAPI backend -> PyTorch model (EfficientNet-B0), with MongoDB Atlas for nutrition data and meal history.

1. The user uploads a photo; React sends it to `POST /predict`.
2. The backend returns the model's top 3 guesses with confidence and nutrition.
3. If the top confidence is below 80%, the page says "Not sure" so the user can pick the right dish from the top 3.
4. The user logs a meal; `GET /meals/today` returns today's meals and totals.

## Model

- EfficientNet-B0, pretrained on ImageNet, fine-tuned on the Food121 dataset (121 dishes: Food-101 plus Indian dishes), trained on Google Colab.
- Two-phase training: first only the new classification layer, then the whole network with a lower learning rate.
- `ML/train.py` is a small first version of the training script. The 121-dish training was done in a Google Colab notebook that isn't included in this repository.

## Results

| Test | Result |
|---|---|
| Food121 test set (121 dishes, about 24,000 images) | 79.1% first-guess accuracy |
| 47 web photos I collected (8 dishes, about 6 each) | 87% first guess, 96% in the top 3 |

Limits, stated honestly:
- The 47-photo test is small and uses web photos, which are usually cleaner than phone photos. I have **not** tested on phone photos, so real-world accuracy is likely lower.
- Weakest on lasagna and pizza, which it sometimes mistakes for Indian dishes (naan, pakoda, paneer butter masala).
- The model can be confidently wrong (for example, 87% confident that a lasagna photo was pizza), so the confidence is not the chance of being right.
- The 80% "not sure" threshold was chosen from the same 47 photos, so it is a reasonable setting, not a validated one.
- One AI-generated photo was excluded from the test because it is not a real photograph.

## Nutrition data

- Values come from USDA FoodData Central, matched automatically and then checked by hand. Wrong matches were removed.
- Nutrition is filled for 71 of the 121 dishes. The rest show "nutrition not available yet".
- Most entries use a 100 g serving; a few have a slice or piece size.
- All numbers are **estimates**. Portion size, oil and recipe change real values a lot. This is not medical or diet advice.

## Run it locally

You need Python 3.13, Node.js, and a free MongoDB Atlas cluster.

```bash
# Backend
cd Backend
python -m pip install -r requirements.txt
# copy .env.example to .env and fill in MONGODB_URI
python load_dishes.py
uvicorn main:app --reload

# Frontend (second terminal)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 (use `localhost`, not `127.0.0.1`, because of the CORS setting).

## Known limitations

- 121 dishes only, and nutrition for fewer.
- No login: all meals go into one shared history.
- Only tested on web photos.
- Not deployed; runs locally.

## Credits

- Food121 dataset (Food-101 and Indian food images) via Hugging Face: ItsNotRohit/Food121-224
- Nutrition data: USDA FoodData Central
- EfficientNet-B0 pretrained weights from torchvision