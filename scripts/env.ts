try { process.loadEnvFile(".env"); } catch { /* the environment is already set, as in Docker */ }
