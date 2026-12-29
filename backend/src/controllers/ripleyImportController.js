const { createHash } = require("crypto");
const express = require("express");
const { previewImport, confirmImport } = require("../services/ripleyImport");

const MAX_FILE_SIZE = "10mb";

// El cuerpo es el archivo tal cual: la huella es el SHA-256 de sus bytes, el
// mismo que da `sha256sum` en el PC.
const jsonFile = express.json({
  limit: MAX_FILE_SIZE,
  strict: true,
  verify: (req, _res, buffer) => { req.fileHash = createHash("sha256").update(buffer).digest("hex"); },
});

function parseFile(req, res, next) {
  jsonFile(req, res, (error) => {
    if (error?.status === 413) return res.status(413).json({ error: "El archivo supera los 10 MB." });
    if (error) return res.status(400).json({ error: "El archivo no es un JSON válido." });
    if (!req.fileHash) return res.status(400).json({ error: "Falta el archivo." });
    next();
  });
}

async function preview(req, res, next) {
  try {
    const { summary } = await previewImport(req.body);
    res.json({ hash: req.fileHash, ...summary });
  } catch (error) {
    next(error);
  }
}

// ?hash= es la huella que devolvió la vista previa; ?forzar=1 acepta quitar
// más del 30 % de los productos actuales.
async function confirm(req, res, next) {
  try {
    if (req.query.hash !== req.fileHash) {
      return res.status(409).json({ error: "El archivo no es el mismo de la vista previa. Vuelve a revisarlo." });
    }
    const result = await confirmImport(req.body, { hash: req.fileHash, force: req.query.forzar === "1", user: req.user });
    res.status(result.ok ? 200 : 500).json(result);
  } catch (error) {
    if (error.requiresForce) return res.status(409).json({ error: error.message, requiresForce: true });
    next(error);
  }
}

module.exports = { parseFile, preview, confirm };
