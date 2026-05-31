# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# The frontend uses Vite, which needs env vars at build time
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL

COPY package*.json ./
RUN npm install

COPY . .

# Run dev mode because the current setup is optimized for it
# but exposed on port 80 for the container
EXPOSE 80

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "80"]

