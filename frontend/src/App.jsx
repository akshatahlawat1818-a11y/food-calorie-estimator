import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const API = "http://localhost:8000";
const MEAL_TYPES = ["breakfast", "lunch", "snack", "dinner"];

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

// today's date in India, as YYYY-MM-DD
function todayIST() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

// move a YYYY-MM-DD date forwards or backwards by some days
function shiftDate(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function QualityBadge({ nutrition }) {
  return (
    <span style={{ fontSize: "0.8em" }}>
      {" "}
      [{nutrition.verified ? "checked" : "auto-matched, approximate"}]
    </span>
  );
}

function TrendChart({ title, data, dataKey, goal, unit }) {
  return (
    <div style={{ width: "100%", maxWidth: 600, margin: "0 auto" }}>
      <h3>{title}</h3>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data}>
          <XAxis dataKey="label" />
          <YAxis domain={[0, (dataMax) => Math.max(Math.ceil(dataMax), goal || 0)]} />
          <Tooltip formatter={(value) => [`${value} ${unit}`, title]} />
          <Bar dataKey={dataKey} fill="#4f7cac" />
          {goal > 0 && <ReferenceLine y={goal} stroke="#666" strokeDasharray="4 4" />}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function App() {
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [servings, setServings] = useState(1);
  const [selectedDate, setSelectedDate] = useState(todayIST);
  const [day, setDay] = useState({ meals: [], total_calories_kcal: 0, total_protein_g: 0 });
  const [range, setRange] = useState([]);
  const [frequent, setFrequent] = useState([]);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [calorieGoal, setCalorieGoal] = useState(() => readSaved("calorieGoal"));
  const [proteinGoal, setProteinGoal] = useState(() => readSaved("proteinGoal"));

  async function loadDay(date) {
    try {
      const response = await fetch(`${API}/meals/day?date=${date}`);
      if (!response.ok) throw new Error(await readError(response));
      setDay(await response.json());
    } catch (err) {
      setError(describe(err));
    }
  }

  async function loadRange(date) {
    try {
      const response = await fetch(`${API}/meals/range?end=${date}&days=7`);
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      setRange(data.days.map((d) => ({ ...d, label: d.date.slice(5) })));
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

  function refreshAll() {
    loadDay(selectedDate);
    loadRange(selectedDate);
    loadFrequent();
  }

  useEffect(() => {
    loadDay(selectedDate);
    loadRange(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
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
      const response = await fetch(`${API}/predict`, { method: "POST", body: formData });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      setPredictions(data.predictions);
    } catch (err) {
      setError(describe(err));
    } finally {
      setLoading(false);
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
      setMessage(`Saved ${saved.dish} as ${saved.meal_type}: ${saved.calories_kcal} kcal`);
      // new meals are always logged for today, so go back to today
      const today = todayIST();
      if (selectedDate !== today) {
        setSelectedDate(today);
      } else {
        loadDay(today);
        loadRange(today);
      }
      loadFrequent();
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
      refreshAll();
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
      refreshAll();
    } catch (err) {
      setError(describe(err));
    }
  }

  async function changeMealType(id, mealType) {
    if (!mealType) return;
    setError("");
    try {
      const response = await fetch(`${API}/meals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meal_type: mealType }),
      });
      if (!response.ok) throw new Error(await readError(response));
      loadDay(selectedDate);
    } catch (err) {
      setError(describe(err));
    }
  }

  const todayStr = todayIST();
  const isToday = selectedDate === todayStr;
  const servingCount = Number(servings) > 0 ? Number(servings) : 1;
  const lowConfidence = predictions.length > 0 && predictions[0].confidence < 0.8;

  const calorieGoalOk = Number(calorieGoal) > 0 && Number(calorieGoal) <= 10000;
  const proteinGoalOk = Number(proteinGoal) > 0 && Number(proteinGoal) <= 1000;
  const calorieGoalUsed = calorieGoalOk ? calorieGoal : "";
  const proteinGoalUsed = proteinGoalOk ? proteinGoal : "";

  const dayKcalPct = percentOf(day.total_calories_kcal, calorieGoalUsed);
  const dayProteinPct = percentOf(day.total_protein_g, proteinGoalUsed);

  const byType = {};
  for (const m of day.meals) {
    const key = m.meal_type ?? "untagged";
    byType[key] = (byType[key] ?? 0) + m.calories_kcal;
  }

      return (
    <div className="app">
      <header>
        <h1>Food Calorie Estimator</h1>
        <p className="muted">
          Upload a meal photo to get estimated calories and protein. All values are estimates,
          not medical advice.
        </p>
      </header>

      {error && <p className="banner error">{error}</p>}
      {message && <p className="banner success">{message}</p>}

      <section className="card">
        <h2>
          Your daily goals <span className="muted">(optional, your own numbers)</span>
        </h2>
        <div className="row">
          <label>
            Calories (kcal)
            <input
              type="number"
              min="0"
              value={calorieGoal}
              onChange={(e) => setCalorieGoal(e.target.value)}
            />
          </label>
          <label>
            Protein (g)
            <input
              type="number"
              min="0"
              value={proteinGoal}
              onChange={(e) => setProteinGoal(e.target.value)}
            />
          </label>
        </div>
        {calorieGoal !== "" && !calorieGoalOk && (
          <p className="muted">Calorie goal must be between 1 and 10000.</p>
        )}
        {proteinGoal !== "" && !proteinGoalOk && (
          <p className="muted">Protein goal must be between 1 and 1000.</p>
        )}
      </section>

      <section className="card">
        <h2>Log a meal</h2>
        <label>
          Servings
          <input
            type="number"
            min="0.5"
            max="20"
            step="0.5"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            style={{ width: 100 }}
          />
        </label>

        {frequent.length > 0 && (
          <div className="block">
            <h3>Quick log (your most logged dishes)</h3>
            <div className="chips">
              {frequent.map((d) => (
                <button
                  key={d.name}
                  className="chip"
                  title={`${d.calories_kcal} kcal per ${d.serving_description}`}
                  onClick={() => logMeal(d.name)}
                >
                  {d.display_name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="block">
          <h3>Search by name</h3>
          <div className="row">
            <input
              type="text"
              placeholder="e.g. lasagna"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && searchDishes()}
            />
            <button onClick={searchDishes}>Search</button>
          </div>
          {searchResults !== null && searchResults.length === 0 && (
            <p className="muted">No dish with nutrition data matches that name.</p>
          )}
          {searchResults?.map((d) => (
            <div key={d.name} className="meal">
              <span>
                {d.display_name}: {d.calories_kcal} kcal, {d.protein_g} g protein for{" "}
                {d.serving_description}
                <QualityBadge nutrition={d} />
              </span>
              <button className="small" onClick={() => logMeal(d.name)}>
                Log
              </button>
            </div>
          ))}
        </div>

        <div className="block">
          <h3>Analyse a photo</h3>
          <input type="file" accept="image/*" onChange={handleChange} />
          {preview && <img className="preview" src={preview} alt="Your meal" />}
          <div>
            <button className="primary" onClick={analyse} disabled={!photo || loading}>
              {loading ? "Analysing..." : "Analyse"}
            </button>
          </div>
        </div>
      </section>

      {predictions.length > 0 && (
        <section className="card">
          <h2>Results</h2>
          {lowConfidence && (
            <p className="notice">Not sure. Please check the list below for the right dish.</p>
          )}
          <ul className="plain">
            {predictions.map((p) => {
              const hasNutrition = p.nutrition?.calories_kcal != null;
              const kcalPct = hasNutrition
                ? percentOf(p.nutrition.calories_kcal * servingCount, calorieGoalUsed)
                : null;
              const proteinPct = hasNutrition
                ? percentOf((p.nutrition.protein_g ?? 0) * servingCount, proteinGoalUsed)
                : null;
              const ratio = hasNutrition ? proteinPer100kcal(p.nutrition) : null;
              return (
                <li key={p.dish}>
                  <strong>{p.dish.replaceAll("_", " ")}</strong>: {Math.round(p.confidence * 100)}% sure
                  {hasNutrition ? (
                    <div>
                      {p.nutrition.calories_kcal} kcal, {p.nutrition.protein_g} g protein for{" "}
                      {p.nutrition.serving_description} (estimate)
                      <QualityBadge nutrition={p.nutrition} />
                      {ratio != null && <div className="muted">About {ratio} g protein per 100 kcal</div>}
                      {kcalPct != null && (
                        <div className="muted">
                          {servingCount} serving(s): about {kcalPct}% of your daily calorie goal{" "}
                          <progress max="100" value={Math.min(kcalPct, 100)} />
                        </div>
                      )}
                      {proteinPct != null && (
                        <div className="muted">
                          {servingCount} serving(s): about {proteinPct}% of your daily protein goal{" "}
                          <progress max="100" value={Math.min(proteinPct, 100)} />
                        </div>
                      )}
                      <div style={{ marginTop: 8 }}>
                        <button className="small primary" onClick={() => logMeal(p.dish)}>
                          This is it, log meal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="muted">Nutrition not available yet</div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="muted">None of these look right? Use "Search by name" above.</p>
        </section>
      )}

      <section className="card">
        <h2>{isToday ? "Today" : selectedDate}</h2>
        <div className="nav">
          <button onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}>Previous day</button>
          <input
            type="date"
            value={selectedDate}
            max={todayStr}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
          />
          <button disabled={isToday} onClick={() => setSelectedDate(shiftDate(selectedDate, 1))}>
            Next day
          </button>
        </div>
        {!isToday && (
          <p className="muted">You are viewing a past day. New meals are logged for today.</p>
        )}

        {day.meals.length === 0 ? (
          <p className="muted">No meals logged.</p>
        ) : (
          <ul className="plain">
            {day.meals.map((m) => (
              <li key={m.id} className="meal">
                <span>
                  {new Date(m.eaten_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Asia/Kolkata",
                  })}{" "}
                  {m.dish} x{" "}
                  {editingId === m.id ? (
                    <input
                      type="number"
                      min="0.5"
                      max="20"
                      step="0.5"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      style={{ width: 80 }}
                    />
                  ) : (
                    <>
                      {m.servings}: {m.calories_kcal} kcal, {m.protein_g} g protein
                    </>
                  )}
                </span>
                <span className="nav">
                  {editingId === m.id ? (
                    <>
                      <button className="small" onClick={() => saveEdit(m.id)}>
                        Save
                      </button>
                      <button className="small" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <select
                        value={m.meal_type ?? ""}
                        onChange={(e) => changeMealType(m.id, e.target.value)}
                      >
                        <option value="" disabled>
                          type
                        </option>
                        {MEAL_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <button className="small" onClick={() => startEdit(m)}>
                        Edit
                      </button>
                      <button className="small" onClick={() => deleteMeal(m.id)}>
                        Delete
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        <p className="totals">
          Total: {day.total_calories_kcal} kcal, {day.total_protein_g} g protein
        </p>
        {day.meals.length > 0 && (
          <p className="muted">
            By meal type:{" "}
            {Object.entries(byType)
              .map(([t, k]) => `${t} ${Math.round(k)} kcal`)
              .join(" | ")}
          </p>
        )}
        {dayKcalPct != null && (
          <p>
            Calories: {dayKcalPct}% of your goal{" "}
            <progress max="100" value={Math.min(dayKcalPct, 100)} />
          </p>
        )}
        {dayProteinPct != null && (
          <p>
            Protein: {dayProteinPct}% of your goal{" "}
            <progress max="100" value={Math.min(dayProteinPct, 100)} />
          </p>
        )}
      </section>

      {range.length > 0 && (
        <section className="card">
          <h2>Last 7 days (ending {selectedDate})</h2>
          <p className="muted">Estimates only. The dashed line is your own goal, if you set one.</p>
          <TrendChart
            title="Calories"
            data={range}
            dataKey="calories_kcal"
            goal={Number(calorieGoalUsed) || 0}
            unit="kcal"
          />
          <TrendChart
            title="Protein"
            data={range}
            dataKey="protein_g"
            goal={Number(proteinGoalUsed) || 0}
            unit="g"
          />
        </section>
      )}
    </div>
  );
}

export default App;