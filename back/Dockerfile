# Se arma desde la raíz del proyecto, porque también lleva las pantallas de web/.
FROM python:3.13-slim
WORKDIR /app/back
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY back/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY back/fletes fletes
COPY web /app/web
USER nobody
CMD ["python","-m","fletes"]
