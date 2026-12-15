.PHONY: dev backend frontend install test scan-test clean

VENV := .venv
PYTHON := $(VENV)/bin/python
PIP := $(VENV)/bin/pip
UVICORN := $(VENV)/bin/uvicorn
export PYTHONPATH := $(CURDIR)

install:
	python3 -m venv $(VENV)
	$(PIP) install -r backend/requirements.txt
	cd frontend && npm install

backend:
	$(UVICORN) backend.app.main:app --reload --reload-dir backend --host 0.0.0.0 --port 8001

frontend:
	@host=$$(grep -E '^SCA_GITLAB_HOST=' .env 2>/dev/null | tail -1 | cut -d= -f2-); \
	cd frontend && NEXT_PUBLIC_GITLAB_HOST=$$host NEXT_PUBLIC_API_URL=http://127.0.0.1:8001 BACKEND_URL=http://127.0.0.1:8001 npm run dev

dev:
	@echo "Starting backend on :8001 and frontend on :3000"
	@trap 'kill 0' EXIT; \
	$(MAKE) backend & \
	$(MAKE) frontend & \
	wait

test:
	$(VENV)/bin/pytest tests/ -v

scan-test:
	$(PYTHON) -m pytest tests/test_scan_pipeline.py -v

clean:
	rm -rf $(VENV) data/clones/* frontend/.next frontend/node_modules
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
