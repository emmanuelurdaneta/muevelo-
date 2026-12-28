# Se arma desde la raíz del proyecto, porque también lleva las pantallas de web/ y front/.
FROM node:22-slim AS front
WORKDIR /app/front
COPY front/package*.json ./
RUN npm ci
COPY web/comun /app/web/comun
COPY front ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app/back
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY back/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY back/fletes fletes
COPY web /app/web
COPY --from=front /app/front/dist /app/front/dist
USER nobody
CMD ["python","-m","fletes"]
