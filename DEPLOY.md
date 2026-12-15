# OpenAI 对话演示部署

此版本提供两种运行方式。GitHub Pages 链接运行本地模拟流程；在服务器运行此目录中的 Node 服务并配置 OpenAI 后，同一页面通过真实模型回答。GitHub Pages 本身不能运行模型后台。

## 启动

需要 Node.js 22.9 或更新版本，以及可访问 OpenAI API 的网络。项目无第三方服务端依赖，不需要安装 npm 包。

```sh
git clone https://github.com/leo131496/emerson_think_tank.git
cd emerson_think_tank
cp .env.example .env
```

在服务器上编辑 `.env`，填写以下三项。

- `OPENAI_API_KEY`：填写 OpenAI API 项目的密钥，仅存放在后台。
- `OPENAI_MODEL`：填写账号可用且支持 Responses API 与结构化输出的模型名。示例 `gpt-6.2-sol` 来自 OpenAI 官方 Node SDK；账号没有该模型权限时需改为可用模型。
- `DEMO_ACCESS_TOKEN`：填写至少 16 位的随机演示访问口令，通过独立方式提供给演示客户。可用 `openssl rand -hex 24` 生成。

```sh
npm start
```

本机访问 `http://localhost:8080`，输入演示访问口令。客户远程访问时，在服务器前配置 HTTPS 反向代理，并转发到 8080 端口。不要把 `.env` 上传到 GitHub。

服务放在独立域名的根路径。反向代理需保留原始 Host 并传递 HTTPS 标记，避免登录和同源检查失败。下面的配置可放入已启用 HTTPS 的 Nginx 站点。

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 90s;
}
```

也可在配置好 `.env` 后使用 Docker 启动服务。

```sh
docker compose up -d --build
docker compose logs --tail=50
```

Compose 默认仅将端口绑定到服务器本机 `127.0.0.1:8080`，供 HTTPS 反向代理使用。容器使用非 root 用户，文件系统只读。

静态版和服务端均需保留 `media/` 中的识别资源。Dockerfile 已包含此目录，独立部署时请允许读取 `/media/*.bin`。识别资源按需加载，图片和语音在浏览器本地处理。登录启用模型问答后，提取文字与转写摘录会按对话规则进入模型请求。识别范围与容量限制见 [README](README.md)。

## 演示流程

1. 查询“化工行业有哪些产品”，追问“还有别的吗”。
2. 追问“配料、混合与物料计量怎么计算”，再提供总量、质量配比和完成时间。
3. 点击“上传附件解析”，上传图片、PDF、DOCX、PPTX、TXT、音频或视频。成功后查看列表中的“查看解析”并展开全文，然后针对正文提问。
4. 指定受众、表达方式和标题，再输入“根据上面的沟通生成 4 页 PPT”或“生成图文”，查看正文并下载。
5. 查询“罗斯蒙特温度传感器与变送器”，追问“生成产品说明书pdf版本”。检查 PDF 说明书工作台中的标题、章节和来源，编辑后下载。前端和服务端请同步升级到 v0.17，模型的结构化回复已支持 `pdf` 类型。

实际模型服务可用时，回答标记为 `OpenAI · 模型名`；GitHub Pages 或未配置服务时显示“模拟演示”。接口失败会明确提示，不会悄悄使用模板冒充真实模型回答。

“上传附件解析”先在浏览器提取正文。启用模型后，每批成功读取的对话附件自动发起一次分析。普通批量入库仍在浏览器中分类。模型请求最多携带最近 10 轮对话、创作要求和 24 份相关资料的摘录，每份最多 16 段。长文档按问题选取片段，不保证覆盖全文。上传的原始二进制文件不会随请求发送。后台使用 `store: false`，不在应用中记录问题、正文或密钥。该设置不等同于承诺供应商侧零保留；如有企业数据要求，需使用获批的 OpenAI 项目及组织设置。

未审核附件可以在当前上传人的对话中分析和生成草稿；公共知识库及正式分发继续受入库审核限制。附件、队列、草稿与会话仍为演示期间的内存状态，刷新或重启会丢失。持久化文件库、正式用户权限、向量检索和真实渠道同步未包含在此服务中。

## 检查

```sh
npm test
curl http://localhost:8080/healthz
```

健康检查中 `configured: true` 表示配置齐全。它不会向 OpenAI 发出请求。确认模型可用时，登录并提出一个新问题，检查回答标识及内容。未填密钥时为模拟模式，填了密钥但缺少模型或口令会在启动时提示。登录会话有效期为 8 小时，每个会话每分钟最多请求 15 次，同时最多 2 个请求，模型请求超时为 60 秒。

测试使用模拟的 OpenAI 响应验证接口协议、引用校验、登录、来源限制和错误处理，不消耗 API 额度，也不能证明真实账号已开通模型。填入真实配置后，需再执行一次真实问答、附件问答和下载验收。

接口根据 [OpenAI 官方 Node SDK 示例](https://github.com/openai/openai-node)及 [Responses API 类型定义](https://github.com/openai/openai-node/blob/master/src/resources/responses/responses.ts)实现。模型用于演示问答和起草，计算和选型结果需人工核对。
