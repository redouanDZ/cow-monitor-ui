# ── المرحلة 1: بناء الواجهة وتجهيز اعتماديات الإنتاج ───────────────────────────
FROM node:22-alpine AS build

# أدوات بناء better-sqlite3 إن لم تتوفر حزمة جاهزة (تبقى في هذه المرحلة فقط ولا تدخل الصورة النهائية)
RUN apk add --no-cache python3 make g++

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ── المرحلة 2: صورة التشغيل (خفيفة، وغير root) ────────────────────────────────
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    PORT=5000 \
    DB_PATH=/app/data/cowmonitor.db

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server

# مجلد قاعدة البيانات (يُربط بـ volume دائم)
RUN mkdir -p /app/data && chown node:node /app/data
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
