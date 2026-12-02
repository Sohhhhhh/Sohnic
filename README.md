# Sohnic

REST API for a multi-branch electronics business that buys components, has boards assembled by third-party manufacturers, and sells through a main branch and sub-branches. It tracks stock across warehouses from purchase to sale, with approval workflows, quality inspection, and scheduled financial reports.

**Stack:** Node.js, TypeScript, Express 5, PostgreSQL 16, Drizzle ORM, Zod, JWT, Nodemailer + Pug, node-cron, Metabase, Docker.

---

## How it works

```
Supplier side                Manufacturing                 Selling
─────────────                ─────────────                 ───────
Purchase request             Manufacturing order           Main branch sells from its own stock
  → approval                   → approval (BOM, stock check)
  → supplier quotations        → materials sent             Sub-branch requests stock
  → purchase order             → in production                → approval → dispatch → receive
  → shipped / delivered        → batches received             → inspection → completed
  → raw materials in stock     → batch inspection
                               → finished goods in stock     Customer sale
                                                               → stock deducted at that branch
Failed inspection → return request → approval → completed
```

- **Main branch** handles procurement, manufacturing, and the central warehouse. **Sub-branches** request stock from it and sell.
- Every branch has one warehouse. Stock is stored per item per warehouse.
- Items are either **raw materials** or **sellable items** (finished goods built from a bill of materials, or resale goods).
- Most workflows are status machines. Invalid transitions return `409` or `400`.

---

## Modules

| Module                        | What it does                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| Auth & Users                  | Login, refresh tokens, set/forgot/change password, activate/deactivate users, role and branch assignment  |
| Suppliers                     | Supplier profiles and the items each supplier provides, with prices and a primary supplier per item       |
| Items                         | Raw materials and sellable items, categories (parent/child), bill of materials                            |
| Purchasing                    | Purchase requests, supplier quotations, purchase orders (approve, ship, deliver, cancel)                  |
| Manufacturers & Manufacturing | Manufacturer profiles, manufacturing orders with BOM-based material lists, partial-delivery batches       |
| Inventory                     | Stock per warehouse, low-stock filter, manual adjustment, stocktake                                       |
| Transfers                     | Sub-branch stock requests: approve (with partial quantities), dispatch, receive, complete, reject, cancel |
| Sales                         | Sales per branch with customers (existing or created on the spot), automatic stock deduction              |
| Inspections & Returns         | Inspections for purchase orders, manufacturing batches, and transfers; returns for failed inspections     |
| Reporting                     | Monthly and annual email reports per branch, plus a Metabase dashboard                                    |

### Roles

`super_admin`, `branch_admin`, `accountant`, `storage_manager`, `inspector`, `cashier`, `hr`.

Branch admins are limited to their own branch's data. Route-level permissions are defined in `src/routes`.

---

## Getting started

Requires Docker and Docker Compose.

```bash
git clone https://github.com/Sohhhhhh/Sohnic
cd Sohnic

cp .env.example .env       # fill in SMTP credentials and JWT secrets

docker-compose up -d --build
docker-compose run --rm app npm run db:seed    # optional demo data
```

Migrations run automatically when the app starts.

| Service    | URL                   |
| ---------- | --------------------- |
| API        | http://localhost:3000 |
| Metabase   | http://localhost:3002 |
| pgAdmin    | http://localhost:5051 |
| PostgreSQL | localhost:5434        |

Credentials for the database and pgAdmin are set in `docker-compose.yml` and `.env`. Change them before deploying anywhere.

### Demo data

`db:seed` **wipes every table**, then loads roughly 1000 sales from January 2025 to today, plus purchasing, manufacturing, transfer, inspection, and return history. It refuses to run when `NODE_ENV=production`.

Run it on the host (`npm run db:seed`) or in the container (`docker-compose run --rm app npm run db:seed`) — both hit the same database.

All demo users share the password `Sohnic123!`.

| Role            | Email              |
| --------------- | ------------------ |
| super_admin     | `soh@soh.com`      |
| branch_admin    | `salma@sohnic.com` |
| accountant      | `rania@sohnic.com` |
| storage_manager | `karim@sohnic.com` |
| inspector       | `amr@sohnic.com`   |
| cashier         | `laila@sohnic.com` |

---

## Scheduled reports

| Job     | Schedule    | Period reported         |
| ------- | ----------- | ----------------------- |
| Monthly | `0 0 1 * *` | Previous calendar month |
| Annual  | `0 0 1 1 *` | Previous calendar year  |

- **super_admin:** one email with a company total, a branch comparison table, and a section per branch.
- **branch_admin:** one email for their own branch only.
- Each branch section has revenue, expenses, profit, top products, and sales by customer type.
- Expenses are delivered purchase orders, plus manufacturing cost for the main branch.
- Recipients come from active users with those roles. Emails are rendered from a Pug template and are not stored.

To test without waiting, call the service once from a script and check your SMTP inbox (Mailtrap works well), or temporarily change a schedule to `* * * * *`.

---

## Analytics dashboard (Metabase)

For interactive analysis such as date ranges and branch filters.

1. Open http://localhost:3002 and create the admin account in the first-run wizard.
2. Add a PostgreSQL database: host `db`, port `5432`, database `sohnic`, with the credentials from your `.env` / `docker-compose.yml`.
3. Wait for the sync, then browse the data and build dashboards.

Metabase reads the database directly, so it bypasses the API's access control. Only give Metabase access to super admins.

**Production note:** connect Metabase with a read-only database user instead of the application user, and hide the `users`, `refresh_tokens`, and `set_password_tokens` tables from it.

## API

Base path: `/api/v1`. Authenticated routes expect `Authorization: Bearer <access token>`. The refresh token is an HTTP-only cookie.

Resources: `auth`, `users`, `suppliers`, `items`, `categories`, `manufacturers`, `manufacturing-orders`, `inventory`, `transfers`, `sales`, `customers`, `inspections`, `returns`, and the `purchasing` routes.

Conventions:

- List endpoints take `page` and `limit` plus resource-specific filters (status, branch, date range, and so on).
- Responses: `{ statusCode, data, size? }`, or `{ statusCode, message }` for actions.
- Request bodies are validated with Zod. Unknown fields are rejected.
- State changes use `PATCH` on an action path, for example `PATCH /manufacturing-orders/:id/approve`.

---

## Design notes

- **Layers:** route → validator → controller → service → repository. Dependencies are wired by hand in `src/containers`, with interfaces in `src/interfaces`.
- **Transactions:** multi-step writes (sale + items + stock deduction, transfer dispatch and receive, purchase order delivery) run in a single transaction.
- **Stock entry points:** raw materials enter on purchase order delivery. Finished goods enter when a manufacturing batch passes inspection. Stock leaves on sales, transfer dispatch, and manufacturing material dispatch.
- **Inspections:** database check constraints enforce exactly one source reference per inspection type, valid quantities, and a defect type on non-passing results.
- **Money:** stored as `numeric` and returned as strings to avoid float errors.

### Known limitations

- Completing a return does not deduct stock.
- Purchase order delivery adds stock before inspection, while manufactured goods are added only after a passed inspection.
- Transfers add stock to the sub-branch on receipt, before the inspection that gates completion.
- A manufacturing order can be completed with fewer batches than ordered.
- Reports do not include supplier cost comparison, stock valuation, or period-over-period growth.

---

## Scripts

```bash
npm run start:dev     # dev server with auto-migrate and nodemon
npm run start:prod    # production
npm run build         # compile TypeScript
npm run db:generate   # generate migrations from the schema
npm run db:migrate    # apply migrations
npm run db:seed       # wipe and reload demo data
npm run db:studio     # Drizzle Studio
```

## Project structure

```
src/
├── config/         # env, database, mailer
├── routes/         # Express routers and permissions
├── validators/     # request validation middleware
├── dtos/           # Zod schemas and DTO types
├── controllers/    # HTTP handlers
├── services/       # business logic
├── repositories/   # data access (Drizzle)
├── interfaces/     # service and repository contracts
├── containers/     # manual dependency injection
├── jobs/           # cron jobs (scheduled reports)
├── templates/      # Pug email templates
├── constants/      # status transition maps
└── types/          # shared types
drizzle/
├── schema/         # tables, enums, relations
├── migrations/
└── seeds/
```
