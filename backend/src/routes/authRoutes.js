const { Router } = require("express");
const authController = require("../controllers/authController");
const { requireAuth, requireAdmin } = require("../middleware/authMiddleware");

const router = Router();

router.post("/register", authController.register);
router.post("/login", authController.login);
router.post("/totp", authController.verifyTotp);
router.get("/failed-attempts", requireAdmin, authController.failedAttempts);
router.get("/trusted-devices", requireAdmin, authController.listTrustedDevices);
router.delete("/trusted-devices", requireAdmin, authController.revokeTrustedDevices);
router.post("/google", authController.googleAuth);
router.get("/me", requireAuth, authController.me);
router.post("/logout", requireAuth, authController.logout);

module.exports = router;
