import { useEffect, useState } from "react";

const API = "http://localhost:8000";

function describe(err) {
  return err.message === "Failed to fetch"
    ? "Could not reach the server. Is the backend running?"
    : err.message;
}

async function readError(response) {
  const body = await response.json().catch(() => ({}));
  return typeof body.detail === "string" ? body.detail : "Server error " + response.status;
}

function App() {
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [servings, setServings] = useState(1);
  const [today, setToday] = useState({
    meals: [],
    total_calories_kcal: 0,
    total_protein_g: 0,
  });

  async function loadToday() {
    try {
      const response = await fetch(`${API}/meals/today`);
      if (!response.ok) throw new Error(await readError(response));
      setToday(await response.json());
    } catch (err) {
      setError(describe(err));
    }
  }

  useEffect(() => {
    loadToday();
  }, []);

  function handleChange(event) {
    const file = event.target.files[0];
    if (!file) return;
    setPhoto(file);
    setPreview(URL.createObjectURL(file));
    setPredictions([]);
    setError("");
    setMessage("");
  }

  async function analyse() {
    if (!photo) return;
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const formData = new FormData();
      formData.append("file", photo);
      const response = await fetch(`${API}/predict`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      setPredictions(data.predictions);
    } catch (err) {
      setError(describe(err));
    } finally {
      setLoading(false);
    }
  }

  async function logMeal(dish) {
    setError("");
    setMessage("");
    if (!(Number(servings) > 0)) {
      setError("Servings must be more than 0.");
      return;
    }
    try {
      const response = await fetch(`${API}/meals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish, servings: Number(servings) }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const saved = await response.json();
      setMessage(`Saved ${saved.dish}: ${saved.calories_kcal} kcal`);
      loadToday();
    } catch (err) {
      setError(describe(err));
    }
  }
async function deleteMeal(id) {
  setError("");
  try {
    const response = await fetch(`${API}/meals/${id}`, { method: "DELETE" });
    if (!response.ok) throw new Error(await readError(response));
    loadToday();
  } catch (err) {
    setError(describe(err));
  }
}
  const lowConfidence = predictions.length > 0 && predictions[0].confidence < 0.8;

  return (
    <div>
      <h1>Food Calorie Estimator</h1>
      <input type="file" accept="image/*" onChange={handleChange} />
      {preview && <img src={preview} alt="Your meal" width="300" />}
      <div>
        <button onClick={analyse} disabled={!photo || loading}>
          {loading ? "Analysing..." : "Analyse"}
        </button>
      </div>

      {error && <p style={{ color: "red" }}>{error}</p>}
      {message && <p style={{ color: "green" }}>{message}</p>}
      {lowConfidence && <p>Not sure. Please check the list below for the right dish.</p>}

      {predictions.length > 0 && (
        <div>
          <label>
            Servings:{" "}
            <input
              type="number"
              min="0.5"
              max="20"
              step="0.5"
              value={servings}
              onChange={(e) => setServings(e.target.value)}
            />
          </label>
        </div>
      )}

      <ul>
        {predictions.map((p) => {
          const hasNutrition = p.nutrition?.calories_kcal != null;
          return (
            <li key={p.dish}>
              <strong>{p.dish.replaceAll("_", " ")}</strong>: {Math.round(p.confidence * 100)}% sure
              {hasNutrition ? (
                <div>
                  {p.nutrition.calories_kcal} kcal, {p.nutrition.protein_g} g protein for{" "}
                  {p.nutrition.serving_description} (estimate)
                  <div>
                    <button onClick={() => logMeal(p.dish)}>This is it, log meal</button>
                  </div>
                </div>
              ) : (
                <div>Nutrition not available yet</div>
              )}
            </li>
          );
        })}
      </ul>

      <h2>Today</h2>
      {today.meals.length === 0 ? (
        <p>No meals logged yet.</p>
      ) : (
        <ul>
          {today.meals.map((m) => (
           <li key={m.id}>
  {new Date(m.eaten_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{" "}
  {m.dish} x {m.servings}: {m.calories_kcal} kcal, {m.protein_g} g protein{" "}
  <button onClick={() => deleteMeal(m.id)}>Delete</button>
</li>
          ))}
        </ul>
      )}
      <p>
        <strong>
          Total: {today.total_calories_kcal} kcal, {today.total_protein_g} g protein
        </strong>
      </p>
    </div>
  );
}

export default App;