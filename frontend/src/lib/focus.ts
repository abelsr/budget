import type { RefObject } from "react"

/**
 * `finalFocus` para un Drawer abierto desde código (no desde un
 * `DrawerTrigger`): devuelve el foco al elemento que lo abrió si sigue en el
 * DOM; si no, deja el comportamiento por defecto de Base UI.
 *
 * Sin esto, cuando el contenido usa `autoFocus` Base UI toma ese input como
 * "elemento previamente enfocado" y, al desmontarse, el foco cae en <body>.
 */
export function returnFocusTo(ref: RefObject<HTMLElement | null>) {
  return () => {
    const element = ref.current
    return element?.isConnected ? element : true
  }
}

/** El elemento enfocado ahora, para recordarlo como "opener" de un sheet. */
export function currentFocusedElement(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}
