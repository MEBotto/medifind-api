# Complete development seed

Run migrations first. Only use an isolated development database. Set NODE_ENV=development, ALLOW_DEMO_SEED=true, DEMO_SEED_DATABASE to the exact DB_DATABASE value, and DEMO_SEED_PASSWORD to a local password of at least 12 characters. Run npm run seed:demo. Existing fixture rows are preserved, including passwords, inventory and favorites. No deletion or reset. All fixtures are fictional. Existing pharmacy demo rows are reused; existing coordinates are not overwritten. Historical delivered orders do not reserve stock. No production bootstrap changes.
