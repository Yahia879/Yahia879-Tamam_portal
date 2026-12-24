export const DIRECT_ORDER_PATH = "/disbursement-orders/new-direct";

export function isDirectOrderTypeStep(params: URLSearchParams) {
  return !params.get("source") && !["requestId", "po", "csr", "orderNumber", "letterNumber"].some(key => params.get(key));
}

export function isDirectMawasimSettlement(params: URLSearchParams) {
  const source = params.get("source");
  return source === "mawasim-selection" || (source === "mawasim-settlement" && params.get("from") === "direct");
}
