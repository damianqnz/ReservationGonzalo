export type ScrollWorldStop = {
  id: string;
  key: string;
  poster: string;
  focusX: number;
};

export const SCROLL_WORLD_STOPS: ScrollWorldStop[] = [
  { id: "chegada", key: "chegada", poster: "/world/stop-0-exterior.webp", focusX: 50 },
  { id: "sala", key: "sala", poster: "/world/stop-1-sala.webp", focusX: 50 },
  { id: "cozinha", key: "cozinha", poster: "/world/stop-2-cocina.webp", focusX: 50 },
  { id: "quarto-1", key: "quarto1", poster: "/world/stop-3-quarto-1.webp", focusX: 50 },
  { id: "quarto-2", key: "quarto2", poster: "/world/stop-4-quarto-2.webp", focusX: 50 },
  { id: "quarto-3", key: "quarto3", poster: "/world/stop-5-quarto-3.webp", focusX: 50 },
  { id: "banheiro", key: "banheiro", poster: "/world/stop-6-banho.webp", focusX: 50 },
  { id: "varanda", key: "varanda", poster: "/world/stop-7-balcao.webp", focusX: 50 },
  { id: "praia", key: "praia", poster: "/world/stop-8-praia.webp", focusX: 50 },
];
