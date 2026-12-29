// Servidor de desarrollo contra la base local (npm run dev:local).
try { require("./local-env").loadLocalEnv(); }
catch (error) { console.error(error.message); process.exit(1); }
require("../src/server").start().catch(error => {
  console.error("No se pudo iniciar con la base local. ¿Ejecutaste npm run db:local:up?", error.message);
  process.exit(1);
});
