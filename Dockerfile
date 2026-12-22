FROM node:24-alpine
WORKDIR /app
COPY menu.js booking.js seating.js seating.css logo.svg favicon.svg ./
COPY fonts ./fonts
COPY assets/hero.webp ./assets/hero.webp
COPY admin ./admin
EXPOSE 3000
CMD ["node","admin/server.cjs"]
