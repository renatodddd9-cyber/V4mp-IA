FROM node:22-bookworm-slim
WORKDIR /app
COPY . .
RUN npm install && npm run db:generate && npm run build
ENV NODE_ENV=production
EXPOSE 3001
CMD ["sh", "-c", "npx prisma db push --schema=server/prisma/schema.prisma && node server/dist/index.js"]
