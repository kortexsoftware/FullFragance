// NichoBot avisa si su burbuja está a la vista para que otros avisos no se le
// peguen en pantallas angostas.
let visible = false;
const listeners = new Set<() => void>();

export function setTipVisible(value: boolean) {
  if (visible === value) return;
  visible = value;
  listeners.forEach(listener => listener());
}

export const isTipVisible = () => visible;

export function subscribeTip(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
