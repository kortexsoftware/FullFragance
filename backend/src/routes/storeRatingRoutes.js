const { Router } = require("express");
const storeRatingController = require("../controllers/storeRatingController");
const { createRateLimiter } = require("../middleware/rateLimit");

// Sin cuenta cualquiera puede calificar: se limita por IP para frenar spam.
const voteLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 20,
  message: "Ya calificaste varias tiendas. Inténtalo nuevamente en una hora.",
});

const router = Router();

router.get("/", storeRatingController.listPublic);
router.post("/", voteLimiter, storeRatingController.create);
router.delete("/:storeId", voteLimiter, storeRatingController.remove);

module.exports = router;
