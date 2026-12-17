import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'Japan Treasure Hunter｜小さな発見を、確かな選択に。',
  description: '日本の商品を、証拠と数字で調べるローカルリサーチノート',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
