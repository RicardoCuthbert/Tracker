import { ArrowLeftRight, Banknote, Briefcase, Bus, Car, Coffee, Gift, GraduationCap, HeartPulse, House, Landmark, PiggyBank, Receipt, RotateCcw,
  ShoppingBag, ShoppingBasket, Smartphone, Tag, Ticket, TrendingUp, Utensils, Wallet, Zap, type LucideIcon } from 'lucide-react';

// Icons are guessed from names in English or Indonesian; there is no icon field in the schema. Unknown names get a generic icon.
const categoryIcons: [RegExp, LucideIcon][] = [
  [/kopi|coffee|cafe|kafe/i, Coffee],
  [/grocer|belanja bulanan|pasar|sayur|supermarket/i, ShoppingBasket],
  [/makan|food|meal|restoran|restaurant|jajan|lunch|dinner/i, Utensils],
  [/transport|ojek|grab|gojek|\bbus\b|kereta|train|commute|parkir/i, Bus],
  [/bensin|fuel|mobil|\bcar\b|motor|\btol\b/i, Car],
  [/listrik|electric|pln|\bair\b|water|utilit/i, Zap],
  [/tagihan|bill|invoice|langganan|subscription/i, Receipt],
  [/sewa|rent|\bkos\b|rumah|home|house|mortgage|kpr/i, House],
  [/sehat|health|dokter|doctor|obat|medic|apotek|pharma/i, HeartPulse],
  [/pulsa|internet|phone|\bhp\b|data|wifi/i, Smartphone],
  [/sekolah|school|kuliah|edu|kursus|course|buku|book/i, GraduationCap],
  [/hadiah|gift|kado|donasi|donation|zakat|sedekah/i, Gift],
  [/hiburan|entertain|film|movie|game|liburan|travel|trip/i, Ticket],
  [/belanja|shop|fashion|baju|cloth/i, ShoppingBag],
  [/gaji|salary|payroll|upah|wage|bonus/i, Briefcase],
  [/invest|dividen|dividend|saham|reksa|bunga|interest/i, TrendingUp],
  [/tabung|saving/i, PiggyBank],
];

export function categoryIcon(name: string | undefined, kind: string): LucideIcon {
  if (kind === 'transfer') return ArrowLeftRight;
  if (kind === 'refund') return RotateCcw;
  return categoryIcons.find(([pattern]) => name && pattern.test(name))?.[1] ?? (kind === 'income' ? Banknote : Tag);
}

export function accountIcon(name: string): LucideIcon {
  if (/tabung|saving|deposito/i.test(name)) return PiggyBank;
  if (/bank|bca|bri|bni|mandiri|cimb|jago|seabank|permata|btn/i.test(name)) return Landmark;
  if (/gopay|ovo|dana|shopeepay|linkaja|e-?wallet|dompet digital/i.test(name)) return Smartphone;
  if (/cash|tunai|dompet|wallet/i.test(name)) return Banknote;
  return Wallet;
}

export const accountKindIcons: Record<string, LucideIcon> = { cash: Banknote, bank: Landmark, 'e-wallet': Smartphone, savings: PiggyBank };
