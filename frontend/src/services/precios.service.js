import api from "./api";

// Descuentos y recargos por medio de pago (lista de precios)
export const preciosService = {
  getAjustes: async () => (await api.get("/precios/ajustes")).data,
  guardarAjustes: async (datos) => (await api.put("/precios/ajustes", datos)).data,
};
