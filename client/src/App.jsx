import { useEffect, useState } from "react";
import "./App.css";

const API = import.meta.env.VITE_API_URL;

export default function App() {
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState(null); // {type: 'error'|'success', text, details}
  const [loading, setLoading] = useState(false);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");

  const loadProducts = async () => {
    const params = new URLSearchParams({ search, category });
    const res = await fetch(`${API}/api/products?${params}`);
    setProducts(await res.json());
  };
  const loadCategories = async () => {
    const res = await fetch(`${API}/api/categories`);
    setCategories(await res.json());
  };

  useEffect(() => { loadCategories(); }, []);
  useEffect(() => {
    const t = setTimeout(loadProducts, 300); // debounce search
    return () => clearTimeout(t);
  }, [search, category]);

  const downloadCsv = (text) => {
    const blob = new Blob([text], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "processed_stock.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (!file) return setMsg({ type: "error", text: "Please select a CSV file first." });
    if (!file.name.toLowerCase().endsWith(".csv"))
      return setMsg({ type: "error", text: "Wrong file type. Only .csv files are allowed." });

    const form = new FormData();
    form.append("file", file);
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/upload`, { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) return setMsg({ type: "error", text: data.error, details: data.details });

      setMsg({
        type: "success",
        text: `${data.message} Total rows: ${data.totalRows} | Duplicates removed: ${data.duplicatesRemoved} | New: ${data.inserted} | Updated: ${data.updated}`,
      });
      downloadCsv(data.csv);
      loadProducts();
      loadCategories();
    } catch {
      setMsg({ type: "error", text: "Cannot reach the server. Please try again." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container">
      <h1>Home Appliances Inventory</h1>

      <form className="card" onSubmit={handleUpload}>
        <h2>Upload Stock CSV</h2>
        <input type="file" accept=".csv" onChange={(e) => setFile(e.target.files[0])} />
        <button disabled={loading}>{loading ? "Uploading..." : "Upload"}</button>
        {msg && (
          <div className={`alert ${msg.type}`}>
            {msg.text}
            {msg.details && <ul>{msg.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
          </div>
        )}
      </form>

      <div className="card">
        <h2>Current Stocks</h2>
        <div className="filters">
          <input placeholder="Search by product name or SKU" value={search}
                 onChange={(e) => setSearch(e.target.value)} />
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>

        <table>
          <thead>
            <tr><th>Product Name</th><th>SKU</th><th>Category</th><th>Stock Qty</th></tr>
          </thead>
          <tbody>
            {products.length === 0 && <tr><td colSpan="4">No records found</td></tr>}
            {products.map((p) => (
              <tr key={p._id}>
                <td>{p.product_name}</td>
                <td>{p.sku}</td>
                <td>{p.category}</td>
                <td className={p.stock_qty < 10 ? "low" : ""}>{p.stock_qty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}