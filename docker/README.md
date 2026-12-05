# Nitro Battle 静态包部署说明

本项目是纯前端静态站（Vite build 产物），按“静态包镜像”方式打包：构建阶段产出 `dist`，运行阶段仅用 nginx 提供静态文件。

## 目标路径

计划挂载路径：

- `main.domain/play/demo/nitro-battle/`

对应容器内文件路径：

- `/usr/share/nginx/html/play/demo/nitro-battle/`

## 构建镜像

在 `D:\Project\nitro-battle`：

```powershell
docker build -t nitro-battle:local .
```

如需自定义子路径（必须与实际挂载路径一致，且带尾随 `/`）：

```powershell
docker build --build-arg VITE_BASE=/play/demo/nitro-battle/ -t nitro-battle:local .
```

## 本地验证

```powershell
docker run --rm -p 18090:80 nitro-battle:local
```

打开：`http://127.0.0.1:18090/play/demo/nitro-battle/`

健康检查：`http://127.0.0.1:18090/healthz`

## 接入 nitrowater-static（推荐做法）

`nitrowater-static` 当前是“多静态站点 + nginx 镜像”组合（见 `D:\Project\nitrowater-static\deploy\docker\docker-compose.yml`）。
把本项目作为一个新静态站点服务加入即可（示例）：

```yaml
  nitro-battle:
    image: ${REGISTRY:-ghcr.io}/${NITRO_BATTLE_REPO:-danburen/nitro-battle}:${NITRO_BATTLE_TAG:-latest}
    container_name: nitrowater-static-nitro-battle
    ports:
      - "${NITRO_BATTLE_BIND:-127.0.0.1}:${NITRO_BATTLE_PORT:-18090}:80"
    healthcheck:
      test: ["CMD-SHELL", "wget -q -O /dev/null http://127.0.0.1/play/demo/nitro-battle/ || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 5s
    mem_limit: 64m
    restart: unless-stopped
    networks:
      - nitrowater-net
```

然后由 `nitrowater-static` 的对外入口（edge nginx / 主站 nginx）把
`/play/demo/nitro-battle/` 反代到该容器（`nitrowater-static-nitro-battle:80`）。
这样最终访问地址为：`https://main.domain/play/demo/nitro-battle/`（以实际主域名为准）。

> 注意：Vite `base` 是构建期写入的。部署路径变化时必须用对应的 `VITE_BASE` 重新构建镜像。

## 说明 / 声明

页面左下角已内置醒目声明：“学习 / 展示用途，本项目仅供学习与展示，请勿公开传播或用于商业用途”。
