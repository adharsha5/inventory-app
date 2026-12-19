import express from "express";
import cors from "cors";
import multer from "multer";
import mongoose from "mongoose";
import dotenv from "dotenv";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

dotenv.config();
const app = express();
app.use(cors({ origin: process.env.CLIENT_URL || "*" }));
app.use(express.json());

/* ---------- DB (cached for serverless) ---------- */
let cached = global._mongo || (global._mongo = { conn: null });
async function connectDB() {
  if (cached.conn) return cached.conn;
  cached.conn = await mongoose.connect(process.env.MONGO_URI);
  return cached.conn;
}
app.use(async (req, res, next) => {
  try { await connectDB(); next(); }
  catch (e) { res.status(500).json({ error: "Database connection failed." }); }
});

const Product = mongoose.models.Product || mongoose.model("Product",
  new mongoose.Schema({
    product_name: { type: String, required: true, trim: true },
    sku: { type: String, required: true, unique: true, trim: true },
    category: { type: String, required: true, trim: true },
    stock_qty: { type: Number, required: true, min: 0 },
  }, { timestamps: true })
);

/* ---------- Upload ---------- */
// memoryStorage because Vercel's filesystem is read-only
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });
const REQUIRED = ["product_name", "sku", "category", "stock_qty"];

app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: "No file uploaded. Please choose a CSV file." });

    const isCsv = file.originalname.toLowerCase().endsWith(".csv");
    if (!isCsv) return res.status(400).json({ error: "Wrong file type. Only .csv files are allowed." });

    if (file.size === 0 || file.buffer.toString().trim() === "")
      return res.status(400).json({ error: "The CSV file is empty." });

    let headers = null, rows;
    try {
      rows = parse(file.buffer, {
        columns: (h) => (headers = h.map((x) => x.trim().toLowerCase())),
        skip_empty_lines: true, trim: true, bom: true,
      });
    } catch (e) {
      return res.status(400).json({ error: "Invalid CSV format. Please check the file structure." });
    }

    if (!headers) return res.status(400).json({ error: "The CSV file is empty." });
    const missing = REQUIRED.filter((c) => !headers.includes(c));
    if (missing.length)
      return res.status(400).json({ error: `Missing column(s): ${missing.join(", ")}. Required: ${REQUIRED.join(", ")}` });
    if (rows.length === 0)
      return res.status(400).json({ error: "The CSV has headers but no data rows." });

    // Validate rows
    const problems = [];
    rows.forEach((r, i) => {
      const line = i + 2; // +1 header, +1 for 1-based
      if (!r.product_name || !r.sku || !r.category)
        problems.push(`Row ${line}: product_name, sku and category cannot be empty`);
      else if (r.stock_qty === "" || !/^\d+$/.test(r.stock_qty))
        problems.push(`Row ${line}: stock_qty must be a whole number (0 or more)`);
    });
    if (problems.length)
      return res.status(400).json({ error: "Invalid data found.", details: problems.slice(0, 10) });

    // Remove duplicate SKUs (keep first occurrence)
    const map = new Map();
    for (const r of rows) {
      const key = r.sku.toUpperCase();
      if (!map.has(key)) map.set(key, {
        product_name: r.product_name, sku: key, category: r.category, stock_qty: Number(r.stock_qty),
      });
    }
    const unique = [...map.values()];
    const duplicatesRemoved = rows.length - unique.length;

    // Insert new SKUs / update existing SKUs
    const result = await Product.bulkWrite(
      unique.map((p) => ({
        updateOne: { filter: { sku: p.sku }, update: { $set: p }, upsert: true },
      }))
    );

    const csv = stringify(unique, { header: true, columns: REQUIRED });
    res.json({
      message: "Stock data saved successfully.",
      totalRows: rows.length,
      duplicatesRemoved,
      inserted: result.upsertedCount,
      updated: result.modifiedCount,
      csv,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error while processing the file." });
  }
});

/* ---------- Products ---------- */
app.get("/api/products", async (req, res) => {
  const { search = "", category = "" } = req.query;
  const q = {};
  if (category) q.category = category;
  if (search) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ product_name: rx }, { sku: rx }];
  }
  res.json(await Product.find(q).sort({ product_name: 1 }));
});

app.get("/api/categories", async (req, res) => {
  res.json((await Product.distinct("category")).sort());
});

// Multer & other errors
app.use((err, req, res, next) => {
  if (err.code === "LIMIT_FILE_SIZE")
    return res.status(400).json({ error: "File too large. Maximum size is 4 MB." });
  res.status(500).json({ error: "Something went wrong." });
});

if (!process.env.VERCEL) app.listen(5000, () => console.log("API on http://localhost:5000"));
export default app;