import { useEffect, useState } from "react";

const API = "http://localhost:8000";

function describe(err) {
  return err.message === "Failed to fetch"
    ? "Could not reach the server. Is the backend running?"
    : err.message;
}

async function readError(response) {
  const body = await response.json().catch(() => ({}));
  if (typeof body.detail === "string") return body.detail;
  if (response.status === 422) return "That value isn't allowed. Check the numbers you entered.";
  return "Server error " + response.status;
}

function readSaved(key) {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function percentOf(part, goal) {
  const g = Number(goal);
  return g > 0 ? Math.round((part / g) * 100) : null;
}

function proteinPer100kcal(nutrition) {
  if (!nutrition || !(nutrition.calories_kcal > 0) || nutrition.protein_g == null) return null;
  return Math.round((nutrition.protein_g / nutrition.calories_kcal) * 1000) / 10;
}

function App() {
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [servings, setServings] = useState(1);
  const [query, setQuery] = useState("");
const [searchResults, setSearchResults] = useState(null); // null means "not searched yet"
const [editingId, setEditingId] = useState(null);
const [editValue, setEditValue] = useState(""); 
const [today, setToday] = useState({
    meals: [],
    total_calories_kcal: 0,
    total_protein_g: 0,
  });
  const [frequent, setFrequent] = useState([]);
  const [calorieGoal, setCalorieGoal] = useState(() => readSaved("calorieGoal"));
  const [proteinGoal, setProteinGoal] = useState(() => readSaved("proteinGoal"));

  async function loadToday() {
    try {
      const response = await fetch(`${API}/meals/today`);
      if (!response.ok) throw new Error(await readError(response));
      setToday(await response.json());
    } catch (err) {
      setError(describe(err));
    }
  }

  async function loadFrequent() {
    try {
      const response = await fetch(`${API}/meals/frequent`);
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      setFrequent(data.dishes);
    } catch (err) {
      setError(describe(err));
    }
  }

  useEffect(() => {
    loadToday();
    loadFrequent();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("calorieGoal", calorieGoal);
      localStorage.setItem("proteinGoal", proteinGoal);
    } catch {
      // saving the goals is optional
    }
  }, [calorieGoal, proteinGoal]);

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
    if (!(Number(servings) > 0 && Number(servings) <= 20)) {
  setError("Servings must be more than 0 and at most 20.");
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
      loadFrequent();
    } catch (err) {
      setError(describe(err));
    }
  }
async function searchDishes() {
  const text = query.trim();
  if (!text) return;
  setError("");
  try {
    const response = await fetch(`${API}/search/dishes?q=${encodeURIComponent(text)}`);
    if (!response.ok) throw new Error(await readError(response));
    const data = await response.json();
    setSearchResults(data.dishes);
  } catch (err) {
    setError(describe(err));
  }
}
  async function deleteMeal(id) {
    setError("");
    setMessage("");
    try {
      const response = await fetch(`${API}/meals/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readError(response));
      loadToday();
      loadFrequent();
    } catch (err) {
      setError(describe(err));
    }
  }
function startEdit(meal) {
  setEditingId(meal.id);
  setEditValue(String(meal.servings));
}

async function saveEdit(id) {
  const value = Number(editValue);
  if (!(value > 0 && value <= 20)) {
    setError("Servings must be more than 0 and at most 20.");
    return;
  }
  setError("");
  try {
    const response = await fetch(`${API}/meals/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ servings: value }),
    });
    if (!response.ok) throw new Error(await readError(response));
    setEditingId(null);
    loadToday();
    loadFrequent();
  } catch (err) {
    setError(describe(err));
  }
}
  const servingCount = Number(servings) > 0 ? Number(servings) : 1;
  const lowConfidence = predictions.length > 0 && predictions[0].confidence < 0.8;
  const calorieGoalOk = Number(calorieGoal) >= 500 && Number(calorieGoal) <= 10000;
const proteinGoalOk = Number(proteinGoal) >= 20 && Number(proteinGoal) <= 1000;
const calorieGoalUsed = calorieGoalOk ? calorieGoal : "";
const proteinGoalUsed = proteinGoalOk ? proteinGoal : "";
const todayKcalPct = percentOf(today.total_calories_kcal, calorieGoalUsed);
const todayProteinPct = percentOf(today.total_protein_g, proteinGoalUsed);

  return (
    <div>
      <h1>Food Calorie Estimator</h1>

      <div>
  <strong>Your daily goals (optional, your own numbers)</strong>
  <div>
    Calories (kcal):{" "}
    <input
      type="number"
      min="0"
      value={calorieGoal}
      onChange={(e) => setCalorieGoal(e.target.value)}
    />{" "}
    Protein (g):{" "}
    <input
      type="number"
      min="0"
      value={proteinGoal}
      onChange={(e) => setProteinGoal(e.target.value)}
    />
  </div>
  {calorieGoal !== "" && !calorieGoalOk && <div>Calorie goal must be between 1 and 10000.</div>}
  {proteinGoal !== "" && !proteinGoalOk && <div>Protein goal must be between 1 and 1000.</div>}
</div>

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

      {frequent.length > 0 && (
        <div>
          <strong>Quick log (your most logged dishes)</strong>
          <div>
            {frequent.map((d) => (
              <button
                key={d.name}
                style={{ margin: "4px" }}
                title={`${d.calories_kcal} kcal per ${d.serving_description}`}
                onClick={() => logMeal(d.name)}
              >
                {d.display_name}
              </button>
            ))}
          </div>
        </div>
      )}
<div>
  <strong>Or search by name</strong>
  <div>
    <input
      type="text"
      placeholder="e.g. lasagna"
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && searchDishes()}
    />{" "}
    <button onClick={searchDishes}>Search</button>
  </div>
  {searchResults !== null && searchResults.length === 0 && (
    <p>No dish with nutrition data matches that name.</p>
  )}
  {searchResults?.map((d) => (
    <div key={d.name}>
      {d.display_name}: {d.calories_kcal} kcal, {d.protein_g} g protein for{" "}
      {d.serving_description}{" "}
      <button onClick={() => logMeal(d.name)}>Log</button>
    </div>
  ))}
</div>
      <h2>Or analyse a photo</h2>
      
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

      <ul>
        {predictions.map((p) => {
          const hasNutrition = p.nutrition?.calories_kcal != null;
          const kcalPct = hasNutrition
            ? percentOf(p.nutrition.calories_kcal * servingCount, calorieGoal)
            : null;
          const proteinPct = hasNutrition
            ? percentOf((p.nutrition.protein_g ?? 0) * servingCount, proteinGoal)
            : null;
          const ratio = hasNutrition ? proteinPer100kcal(p.nutrition) : null;
          return (
            <li key={p.dish}>
              <strong>{p.dish.replaceAll("_", " ")}</strong>: {Math.round(p.confidence * 100)}% sure
              {hasNutrition ? (
                <div>
                  {p.nutrition.calories_kcal} kcal, {p.nutrition.protein_g} g protein for{" "}
                  {p.nutrition.serving_description} (estimate)
                  {ratio != null && <div>About {ratio} g protein per 100 kcal</div>}
                  {kcalPct != null && (
                    <div>
                      {servingCount} serving(s): about {kcalPct}% of your daily calorie goal{" "}
                      <progress max="100" value={Math.min(kcalPct, 100)} />
                    </div>
                  )}
                  {proteinPct != null && (
                    <div>
                      {servingCount} serving(s): about {proteinPct}% of your daily protein goal{" "}
                      <progress max="100" value={Math.min(proteinPct, 100)} />
                    </div>
                  )}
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
  {m.dish} x{" "}
  {editingId === m.id ? (
    <>
      <input
        type="number" min="0.5" max="20" step="0.5"
        value={editValue}
        onChange={(e) => setEditValue(e.target.value)}
      />{" "}
      <button onClick={() => saveEdit(m.id)}>Save</button>{" "}
      <button onClick={() => setEditingId(null)}>Cancel</button>
    </>
  ) : (
    <>
      {m.servings}: {m.calories_kcal} kcal, {m.protein_g} g protein{" "}
      <button onClick={() => startEdit(m)}>Edit</button>{" "}
      <button onClick={() => deleteMeal(m.id)}>Delete</button>
    </>
  )}
</li>
          ))}
        </ul>
      )}
      <p>
        <strong>
          Total: {today.total_calories_kcal} kcal, {today.total_protein_g} g protein
        </strong>
      </p>
      {todayKcalPct != null && (
        <p>
          Calories so far: {todayKcalPct}% of your goal{" "}
          <progress max="100" value={Math.min(todayKcalPct, 100)} />
        </p>
      )}
      {todayProteinPct != null && (
        <p>
          Protein so far: {todayProteinPct}% of your goal{" "}
          <progress max="100" value={Math.min(todayProteinPct, 100)} />
        </p>
      )}
    </div>
  );
}

export default App;