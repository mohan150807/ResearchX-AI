// Downloadable Python reference architecture blueprint matching the ResearchX AI PDF specification:
// FastAPI + LangGraph + SQLite + PyMuPDF + Pandas + NumPy + Scikit-learn + python-docx + ReportLab

export function downloadPythonStackBlueprint() {
  const bundle = `# ResearchX AI — Python Reference Stack Blueprint
# Stack: FastAPI · LangGraph · SQLite · PyMuPDF · Pandas · NumPy · Scikit-learn · python-docx · ReportLab

## requirements.txt
fastapi>=0.115.0
uvicorn[standard]>=0.30.0
langgraph>=0.2.0
pydantic>=2.9.0
pymupdf>=1.24.0
pandas>=2.2.0
numpy>=1.26.0
scipy>=1.14.0
statsmodels>=0.14.0
scikit-learn>=1.5.0
python-docx>=1.1.0
reportlab>=4.2.0
google-genai>=1.0.0
sqlalchemy>=2.0.0

## database.py (SQLite)
import sqlite3
from pathlib import Path

DB_PATH = Path("researchx.db")

def init_db():
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                owner_id TEXT NOT NULL,
                title TEXT NOT NULL,
                research_question TEXT NOT NULL,
                status TEXT DEFAULT 'draft',
                report_markdown TEXT DEFAULT '',
                human_approved INTEGER DEFAULT 0,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS agent_runs (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                status TEXT NOT NULL,
                summary TEXT DEFAULT '',
                attempt INTEGER DEFAULT 1,
                duration_ms INTEGER DEFAULT 0,
                FOREIGN KEY(project_id) REFERENCES projects(id)
            )
        """)

## analysis.py (Pandas, NumPy, Scikit-learn)
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import r2_score, root_mean_squared_error, mean_absolute_error

def analyze_dataset(csv_path: str, target: str, predictors: list[str]):
    df = pd.read_csv(csv_path).drop_duplicates().dropna(subset=[target, *predictors])
    X, y = df[predictors].to_numpy(), df[target].to_numpy()
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

    results = {}
    for name, model in [
        ("OLS Linear Regression", LinearRegression()),
        ("Ridge Regression", Ridge(alpha=1.0)),
        ("Random Forest", RandomForestRegressor(n_estimators=100, random_state=42)),
    ]:
        model.fit(X_train, y_train)
        pred = model.predict(X_test)
        results[name] = {
            "test_r2": round(float(r2_score(y_test, pred)), 4),
            "test_rmse": round(float(root_mean_squared_error(y_test, pred)), 4),
            "test_mae": round(float(mean_absolute_error(y_test, pred)), 4),
        }
    return {
        "rows": len(df),
        "descriptive": df[predictors + [target]].describe().to_dict(),
        "correlations": df[predictors + [target]].corr().to_dict(),
        "ml_models": results,
    }

## pdf_extract.py (PyMuPDF — retains exact page numbers)
import fitz

def extract_pdf_pages(pdf_bytes: bytes) -> list[dict]:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    return [
        {"page": idx + 1, "text": page.get_text("text").strip()}
        for idx, page in enumerate(doc)
        if page.get_text("text").strip()
    ]

def extract_pdf_text(pdf_bytes: bytes) -> str:
    pages = extract_pdf_pages(pdf_bytes)
    return "\\n\\n".join(f"### [Page {p['page']}]\\n{p['text']}" for p in pages)

## reports.py (python-docx & ReportLab)
from docx import Document
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

def export_docx(title: str, markdown_text: str, out_path: str):
    doc = Document()
    doc.add_heading(title, level=0)
    for line in markdown_text.splitlines():
        if line.startswith("## "):
            doc.add_heading(line[3:], level=2)
        elif line.strip():
            doc.add_paragraph(line)
    doc.save(out_path)

def export_pdf(title: str, markdown_text: str, out_path: str):
    c = canvas.Canvas(out_path, pagesize=A4)
    y = 780
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, y, title)
    y -= 28
    c.setFont("Helvetica", 10)
    for line in markdown_text.splitlines():
        if y < 60:
            c.showPage()
            y = 780
        c.drawString(50, y, line[:105])
        y -= 14
    c.save()

## graph.py (LangGraph Seven-Agent Orchestration)
from typing import TypedDict, Literal
from langgraph.graph import StateGraph, END

class ResearchState(TypedDict):
    question: str
    plan: str
    literature: str
    data_analysis: str
    hypotheses: str
    experiment: str
    critic_verdict: Literal["approved", "revision_required"]
    report: str
    revisions: int

def build_research_graph(nodes: dict):
    graph = StateGraph(ResearchState)
    for name, fn in nodes.items():
        graph.add_node(name, fn)
    graph.set_entry_point("lead")
    graph.add_edge("lead", "literature")
    graph.add_edge("lead", "data")
    graph.add_edge(["literature", "data"], "hypothesis")
    graph.add_edge("hypothesis", "experiment")
    graph.add_edge("experiment", "critic")
    graph.add_conditional_edges(
        "critic",
        lambda s: "hypothesis" if s["critic_verdict"] == "revision_required" and s["revisions"] < 2 else "report",
        {"hypothesis": "hypothesis", "report": "report"},
    )
    graph.add_edge("report", END)
    return graph.compile()

## main.py (FastAPI)
from fastapi import FastAPI, UploadFile, File
from pydantic import BaseModel
from database import init_db
from pdf_extract import extract_pdf_text

app = FastAPI(title="ResearchX AI Backend")
init_db()

class ResearchRequest(BaseModel):
    title: str
    research_question: str

@app.get("/api/health")
def health():
    return {"ok": True}

@app.post("/api/extract-pdf")
async def extract_pdf(file: UploadFile = File(...)):
    content = await file.read()
    return {"filename": file.filename, "text": extract_pdf_text(content)}
`;

  const blob = new Blob([bundle], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'researchx_python_stack_blueprint.md';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadN8nWorkflowTemplate() {
  const workflow = {
    name: 'ResearchX AI — Human Approval & Export Automation',
    nodes: [
      {
        parameters: {
          httpMethod: 'POST',
          path: 'researchx-pipeline-complete',
          options: {},
        },
        name: 'ResearchX Webhook',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [240, 300],
      },
      {
        parameters: {
          conditions: {
            boolean: [
              {
                value1: '={{ $json.body.humanApproved }}',
                value2: true,
              },
            ],
          },
        },
        name: 'Human Approved?',
        type: 'n8n-nodes-base.if',
        typeVersion: 2,
        position: [480, 300],
      },
      {
        parameters: {
          method: 'POST',
          url: 'https://your-fastapi-host/api/reports/archive',
          sendBody: true,
          jsonBody: '={{ $json.body }}',
        },
        name: 'Archive Report & Notify',
        type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4,
        position: [740, 220],
      },
      {
        parameters: {
          method: 'POST',
          url: 'https://your-fastapi-host/api/notifications/pending-review',
          sendBody: true,
          jsonBody: '={{ { projectId: $json.body.projectId, status: "awaiting_human_approval" } }}',
        },
        name: 'Send Approval Reminder',
        type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4,
        position: [740, 380],
      },
    ],
    connections: {
      'ResearchX Webhook': {
        main: [[{ node: 'Human Approved?', type: 'main', index: 0 }]],
      },
      'Human Approved?': {
        main: [
          [{ node: 'Archive Report & Notify', type: 'main', index: 0 }],
          [{ node: 'Send Approval Reminder', type: 'main', index: 0 }],
        ],
      },
    },
    active: false,
    settings: {},
  };

  const blob = new Blob([JSON.stringify(workflow, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'researchx_n8n_workflow.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
