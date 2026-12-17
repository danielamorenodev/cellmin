import { useEffect, useState } from "react";

// Resalta por un momento la fila recién agregada (o sumada) de una lista,
// para que se vea qué pasó al elegir un producto.
export function useResaltado(duracion = 1800) {
  const [clave, setClave] = useState(null);
  useEffect(() => {
    if (clave == null) return;
    const t = setTimeout(() => setClave(null), duracion);
    return () => clearTimeout(t);
  }, [clave, duracion]);
  return [clave, setClave];
}

// Clases de la fila resaltada
export const CLASE_RESALTADA = "bg-green-50 transition-colors";
