"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/shared/api/client";
import type { RipleyImportExample, RipleyImportPreview, RipleyImportResult } from "@/shared/api/types";
import { useAdmin } from "../AdminContext";
import { Panel, SectionHeader } from "./ui";
import styles from "./admin.module.css";
import own from "./RipleyImportSection.module.css";

// El hosting del sitio corta las solicitudes de más de 4,5 MB.
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const number = (value: number) => value.toLocaleString("es-CL");
const price = (value: number | null | undefined) => (value == null ? "sin precio" : `$${number(value)}`);
const dateFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" });

const ROWS = [
  { key: "added", label: "Nuevos", help: "No estaban guardados y se agregan." },
  { key: "updated", label: "Actualizados", help: "Ya estaban y se guardan con los datos del archivo." },
  { key: "removed", label: "Que desaparecen", help: "Están guardados, pero no vienen en el archivo." },
  { key: "unmatched", label: "Sin emparejar", help: "Por ahora ninguna otra tienda vende el mismo perfume." },
  { key: "invalid", label: "Inválidos", help: "Tienen datos incorrectos y no se guardan." },
] as const;

function exampleText(item: RipleyImportExample) {
  const name = item.brand && !item.name.toLowerCase().includes(item.brand.toLowerCase()) ? `${item.brand} ${item.name}` : item.name;
  const changed = item.previousPrice !== undefined && item.previousPrice !== item.price;
  return `${name} · ${changed ? `${price(item.previousPrice)} a ` : ""}${price(item.price)}`;
}

export function RipleyImportPreviewTable({ preview }: { preview: RipleyImportPreview }) {
  return (
    <div className={styles.tableWrap}>
      <table className={`${styles.table} ${own.table}`}>
        <thead><tr><th>Resultado</th><th className={styles.numeric}>Cantidad</th><th>Ejemplos</th></tr></thead>
        <tbody>
          {ROWS.map(({ key, label, help }) => {
            const examples = key === "invalid"
              ? preview.examples.invalid.map((item) => ({ id: `fila-${item.row}`, text: `Fila ${item.row}${item.name ? ` (${item.name})` : ""}: ${item.reason}` }))
              : preview.examples[key].map((item) => ({ id: item.sku, text: exampleText(item) }));
            return (
              <tr key={key}>
                <td><strong>{label}</strong><small>{help}</small></td>
                <td className={`${styles.numeric} ${own.count}`}>{number(preview.counts[key])}</td>
                <td>{examples.length
                  ? <ul className={own.examples}>{examples.map((item) => <li key={item.id}>{item.text}</li>)}</ul>
                  : <span className={own.none}>Ninguno</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RipleyImportSection() {
  const { reload } = useAdmin();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<RipleyImportPreview | null>(null);
  const [result, setResult] = useState<RipleyImportResult | null>(null);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState<"preview" | "confirm" | null>(null);
  const [error, setError] = useState("");

  function reset() {
    setFile(null);
    setPreview(null);
    setForce(false);
    if (input.current) input.current.value = "";
  }

  async function review(selected: File | undefined) {
    setFile(null);
    setPreview(null);
    setResult(null);
    setForce(false);
    setError("");
    if (!selected) return;
    if (selected.size > MAX_FILE_BYTES) {
      setError("El archivo supera los 4 MB que acepta el sitio. Revisa que sea el que generó el comando.");
      return;
    }
    setBusy("preview");
    try {
      const text = await selected.text();
      setPreview(await api.previewRipleyImport(text));
      setFile({ name: selected.name, text });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "No se pudo leer el archivo.");
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!file || !preview) return;
    setBusy("confirm");
    setError("");
    try {
      setResult(await api.confirmRipleyImport(file.text, preview.hash, force));
      reset();
      void reload();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "No se pudo guardar el catálogo.");
      // 409: lo guardado cambió desde la vista previa; hay que mirar los números otra vez.
      if (reason instanceof ApiError && reason.status === 409) {
        setForce(false);
        await api.previewRipleyImport(file.text).then(setPreview).catch(() => undefined);
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <SectionHeader title="Subir Ripley" description="Carga los precios de Ripley que leíste desde tu PC. Nada cambia en el sitio hasta que confirmes." />

      <Panel title="Archivo">
        <ol className={own.steps}>
          <li>En tu PC, dentro de la carpeta <code>backend</code>, ejecuta <code>npm run scrape:ripley</code>.</li>
          <li>Elige el archivo <code>ripley-AAAA-MM-DD.json</code> que se generó. Sirve por 48 horas.</li>
        </ol>
        <label className={own.picker}>
          Archivo de Ripley
          <input ref={input} type="file" accept=".json,application/json" disabled={busy !== null} onChange={(event) => void review(event.target.files?.[0])} />
        </label>
        {busy === "preview" && <p className={styles.panelMeta} role="status">Revisando el archivo…</p>}
        {error && <p className={own.error} role="alert">{error}</p>}
      </Panel>

      {preview && file && (
        <Panel title="Vista previa">
          <div className={own.summary}>
            <p>El archivo trae {number(preview.counts.total)} productos. Hoy hay {number(preview.counts.current)} de Ripley guardados.</p>
            <small>{file.name} · leído el {dateFormat.format(new Date(preview.scrapedAt))}</small>
          </div>
          <RipleyImportPreviewTable preview={preview} />
          {preview.requiresForce && (
            <div className={own.guard}>
              <p>
                Este archivo quitaría el {preview.removedPercent.toLocaleString("es-CL")} % de los productos de Ripley. Puede estar incompleto: si no lo esperabas, genera otro.
              </p>
              <label>
                <input type="checkbox" checked={force} disabled={busy !== null} onChange={(event) => setForce(event.target.checked)} />
                Forzar: quitar {number(preview.counts.removed)} productos de todas formas
              </label>
            </div>
          )}
          <div className={own.actions}>
            <button type="button" className={styles.primaryButton} onClick={() => void confirm()} disabled={busy !== null || (preview.requiresForce && !force)}>
              {busy === "confirm" ? "Guardando…" : "Confirmar"}
            </button>
            <button type="button" className={styles.ghostButton} onClick={reset} disabled={busy !== null}>Cancelar</button>
          </div>
        </Panel>
      )}

      {result && (
        <Panel title="Ripley actualizado">
          <div className={own.result} role="status">
            <p>
              Se guardaron {number(result.summary.counts.added + result.summary.counts.updated)} productos:{" "}
              {number(result.summary.counts.added)} nuevos y {number(result.summary.counts.updated)} actualizados.
              Se quitaron {number(result.summary.counts.removed)} y se omitieron {number(result.summary.counts.invalid)} inválidos.
            </p>
            <p>El sitio mostrará los precios nuevos en unos minutos.</p>
            {result.warning && <p className={own.error}>{result.warning}</p>}
            <p className={own.hash}>Registro {result.importId} · huella {result.hash}</p>
          </div>
        </Panel>
      )}
    </>
  );
}
