FROM mcr.microsoft.com/playwright:v1.51.1-noble
RUN npm install --prefix /opt/p79 --no-audit --no-fund --ignore-scripts playwright@1.51.1
ENV NODE_PATH=/opt/p79/node_modules
WORKDIR /repo
