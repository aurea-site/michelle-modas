const mainKey = "mm_full_mvp_v3";
const receiptsKey = "mm_sales_receipts_v1";

export function loadStore(storage) {
  let main = storage.getItem(mainKey), receipts = storage.getItem(receiptsKey);
  const record = main === null ? {} : JSON.parse(main);
  if (!record || typeof record !== "object" || Array.isArray(record)) throw Error("Base inválida.");
  const data = { products: [], clients: [], cash: [], ...record,
    receipts: receipts === null ? [] : JSON.parse(receipts) };
  for (const key of ["products", "clients", "cash", "receipts"]) {
    if (!Array.isArray(data[key])) throw Error("Lista inválida em " + key);
  }

  let savedList = data.receipts;
  function persist(next) {
    if (main !== storage.getItem(mainKey) || receipts !== storage.getItem(receiptsKey)) {
      throw Error("Os dados mudaram em outra aba. Recarregue para conferir antes de salvar.");
    }
    const { receipts: list, ...rest } = next;
    // Mantém campos legados, inclusive os que a tela atual desconhece.
    const newMain = JSON.stringify({ ...record, ...rest });
    const newReceipts = list === savedList ? receipts : JSON.stringify(list);
    const changed = newReceipts !== receipts;
    if (changed) storage.setItem(receiptsKey, newReceipts);
    try {
      storage.setItem(mainKey, newMain);
    } catch (err) {
      if (changed) {
        if (receipts === null) storage.removeItem(receiptsKey);
        else storage.setItem(receiptsKey, receipts);
      }
      throw err;
    }
    main = newMain;
    receipts = newReceipts;
    savedList = list;
  }
  return { data: { ...data }, persist };
}
