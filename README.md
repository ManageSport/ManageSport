# ManageSport

Hệ thống Quản lý & Đặt lịch Sân tập Thể thao (**SportHub Pro**) gồm Frontend (React + TypeScript + Vite) và Backend (FastAPI + SQLAlchemy 2.0).

## Cấu trúc dự án

- `src/` — **Frontend**: React, TypeScript, Tailwind CSS, Vite (5-role RBAC UI & permission guards).
- `backend/` — **Backend**: Python FastAPI (`backend/app/`), bộ test (`backend/tests/`), scripts (`backend/scripts/`), tài liệu API (`backend/API_GROUP_4_7.md`, `backend/openapi.json`), và tài liệu tham chiếu/SQL nhóm API 1–3 (`backend/docs/groups_1_3/`).

## Chạy dự án

### Frontend
```bash
npm install
npm run dev
```

### Backend
```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload
```
