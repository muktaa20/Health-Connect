# Health Connect

A doctor-booking website: patients find a doctor, book and pay for visits, and keep their records.
Doctors and admins have their own pages.

- `src/`: the website (React and Vite)
- `Backend/`: the API (Express). Data is kept in `Backend/data/db.json`, or in MongoDB if you set one up.

## Run it on your computer

You need Node 22 or newer.

```bash
npm install
cd Backend
npm install
cp .env.example .env    # then set JWT_SECRET
npm run dev             # API on http://localhost:8000
```

In a second terminal, from the project folder:

```bash
npm run dev             # website on http://localhost:5173
```

## Check your changes

```bash
npx eslint .
cd Backend && npm test
```

The tests start their own server with a throwaway database. They never use the database or payment keys in
`Backend/.env`. To run them against MongoDB, set `TEST_MONGODB_URI` to a database you can throw away.

## Put it online

1. **Backend:** copy the settings in `Backend/.env.example` to your host. Set `NODE_ENV=production`, a long random
   `JWT_SECRET`, `CORS_ORIGIN` (the website's address) and `ADMIN_EMAILS`. Appointment times use
   `CLINIC_TIMEZONE`, which is `Asia/Kolkata` unless you change it.
2. **Website:** copy `.env.example` to `.env.production`, set `VITE_API_URL` to the backend's address, then run
   `npm run build` and upload `dist/`. The build stops if the address is missing.
3. Set the website host to serve `index.html` for every address, so links like `/doctor/cardiology` open directly.
