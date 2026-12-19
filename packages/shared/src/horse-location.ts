/** Nơi HorseRoute giao ngựa lần gần nhất. Sau khi giao, hệ thống không theo dõi ngựa nữa. */
export type HorseDelivery = { address: string; country: string; deliveredAt: string | null; orderCode: string };

/** Đơn cũ ghi khu vực Trung Quốc chỉ bằng chữ Hán, đơn mới ghi "Tên Việt · 中文": chỉ so phần chữ Hán. */
const plain = (text: string) => text.replace(/[^,/·]+ · (?=\p{Script=Han})/gu, ' ').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Hai địa chỉ được coi là một nơi khi cùng nước và chỉ khác dấu, hoa thường hoặc dấu câu. */
export const samePlace = (a: { address: string; country: string }, b: { address: string; country: string }) =>
  a.country === b.country && plain(a.address) === plain(b.address);
