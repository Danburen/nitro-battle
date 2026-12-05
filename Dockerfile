# 静态游戏镜像：构建 Vite SPA，nginx 只提供静态文件。
# 默认部署路径：/play/demo/nitro-battle/
#   docker build -t nitro-battle:local .
#   docker run --rm -p 18090:80 nitro-battle:local
#   # 浏览器打开 http://127.0.0.1:18090/play/demo/nitro-battle/
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi

COPY . .

# 部署子路径。Vite base 在构建时写入产物，必须与实际挂载路径一致。
ARG VITE_BASE=/play/demo/nitro-battle/
ENV VITE_BASE=${VITE_BASE}

RUN npm run build

FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
RUN rm -rf /usr/share/nginx/html/*

# 产物放到与 URL 路径一致的目录，便于作为静态包直接挂载/代理。
COPY --from=build /app/dist /usr/share/nginx/html/play/demo/nitro-battle

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/play/demo/nitro-battle/ >/dev/null || exit 1
