"use client";

import { useEffect, useState } from "react";
import { api, ApiError, type TrustedDevice } from "@/shared/api/client";
import { Panel, SectionHeader } from "./ui";
import styles from "./admin.module.css";

const date = (value: string) => new Date(value).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" });

export function SecuritySection() {
  const [devices, setDevices] = useState<TrustedDevice[] | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.trustedDevices()
      .then((list) => { if (!cancelled) { setDevices(list); setError(""); } })
      .catch(() => { if (!cancelled) setError("No se pudo cargar la lista de dispositivos."); });
    return () => { cancelled = true; };
  }, [attempt]);

  async function closeAll() {
    setClosing(true);
    setError("");
    try {
      await api.revokeTrustedDevices();
      setDevices([]);
      setStatus("Listo. Se cerraron las demás sesiones y todos los dispositivos volverán a pedir el código.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "No se pudo cerrar en todos los dispositivos.");
    } finally {
      setClosing(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <SectionHeader title="Seguridad" description="Dispositivos donde entras solo con tu contraseña, sin el código del autenticador." />
      <Panel title="Dispositivos de confianza" meta="Duran 30 días">
        {error && <p className={styles.loginError} role="alert">{error}{" "}
          {!devices && <button type="button" className={styles.ghostButton} onClick={() => setAttempt((value) => value + 1)}>Reintentar</button>}
        </p>}
        {status && <p role="status" className={styles.formStatus}>{status}</p>}
        {!devices && !error && <p role="status">Cargando dispositivos…</p>}
        {devices?.length === 0 && <p className={styles.empty}>No hay dispositivos de confianza. Para agregar uno, marca «Recordar este dispositivo por 30 días» al ingresar el código.</p>}
        {devices && devices.length > 0 && <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr><th>Dispositivo</th><th>Agregado</th><th>Último uso</th><th>Vence</th></tr></thead>
          <tbody>{devices.map((device) => <tr key={device.id}>
            <td><strong>{device.label}</strong>{device.current && " · Este dispositivo"}</td>
            <td>{date(device.createdAt)}</td><td>{date(device.lastUsedAt)}</td><td>{date(device.expiresAt)}</td>
          </tr>)}</tbody>
        </table></div>}
        <div className={styles.securityActions}>
          <p>Úsalo si perdiste un equipo o no reconoces alguno. Tu sesión en esta ventana sigue abierta; las demás se cierran. Cambiar la contraseña también olvida todos los dispositivos.</p>
          {confirming ? <div>
            <button type="button" className={styles.primaryButton} onClick={closeAll} disabled={closing}>{closing ? "Cerrando…" : "Sí, cerrar en todos"}</button>
            <button type="button" className={styles.ghostButton} onClick={() => setConfirming(false)} disabled={closing}>Cancelar</button>
          </div> : <button type="button" className={styles.primaryButton} onClick={() => { setStatus(""); setConfirming(true); }}>Cerrar en todos los dispositivos</button>}
        </div>
      </Panel>
    </>
  );
}
