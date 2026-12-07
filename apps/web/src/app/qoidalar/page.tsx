import type { Metadata } from 'next';
import { LegalPage, type LegalSection } from '../legal-page';

export const metadata: Metadata = { title: 'Platforma qoidalari · Sessiya' };

const sections: LegalSection[] = [
  {
    title: 'Qanday boshlash kerak',
    items: [
      "Telegram orqali kiring, so'ng profilni to'ldiring: universitet, yo'nalish, kurs va semestr. Profilni keyin «Profil» bo'limida o'zgartirish mumkin.",
      "Fanlar ro'yxatidan kerakli fanni tanlang. Sotib olinmagan fanda 10 ta namuna savolni sinab ko'rish mumkin.",
      "Fanni ochish uchun faollashtirish kodini fan sahifasida kiriting yoki administrator bilan bog'laning.",
    ],
  },
  {
    title: 'Mashq (Practice)',
    items: [
      "Mavzularni yoki savollar oralig'ini va savollar sonini tanlab mashq qilasiz. Mashq ball bermaydi va reytingga ta'sir qilmaydi.",
      "«Qayta ishlash» oxirgi yakunlangan mashqdagi savollarni qayta ishlash imkonini beradi.",
    ],
  },
  {
    title: 'Imtihon simulyatsiyasi',
    items: [
      "Imtihon vaqt bilan cheklangan. Vaqt tugaganda sahifada bo'lsangiz, javoblaringiz avtomatik yuboriladi; qaytib kelinmagan imtihon ball bermaydi.",
      "Har savol ko'pi bilan 1.2 ball. Bir nechta to'g'ri javobli savolda ball to'g'ri javoblar soniga bo'linadi.",
      "Natija maksimal ballning kamida 70% bo'lsa, imtihon o'tilgan hisoblanadi va to'plangan ball universitet reytingiga qo'shiladi. 70% dan past bo'lsa, natija ko'rsatiladi, lekin reytingga ball qo'shilmaydi.",
      "Yakunlangan imtihon natijasi va berilgan ball o'zgartirilmaydi.",
    ],
  },
  {
    title: 'Duel',
    items: [
      "Duel taklif havolasi orqali boshlanadi. Ikkala ishtirokchida ham fan ochiq bo'lishi kerak.",
      "Har savolga 30 soniya beriladi, yuborilgan javob yakuniy. Internet uzilishi duelni to'xtatmaydi; «Chiqish» tasdiqlansa, mag'lubiyat hisoblanadi.",
    ],
  },
  {
    title: 'Halollik qoidalari',
    items: [
      "Imtihon va duelni o'zingiz ishlang: boshqa odam sizning akkauntingizda ishlashi, javoblarni avtomatik topadigan dasturlar yoki platformadagi xatolardan foydalanish taqiqlanadi.",
      "Reytingni sun'iy oshirishga urinish (bir nechta akkaunt, kelishilgan duellar va h.k.) ballarni bekor qilish va akkauntni bloklashga olib keladi.",
      "Savollar va javoblarni ekran rasmi yoki boshqa usulda tarqatmang.",
      "Boshqa foydalanuvchilarni haqoratlovchi yoki nomaqbul ism qo'ymang.",
    ],
  },
  {
    title: 'Yordam',
    items: [
      "Kirish, to'lov yoki savollardagi xato bo'yicha administrator bilan bog'laning.",
    ],
  },
];

export default function RulesPage() {
  return (
    <LegalPage
      title="Platforma qoidalari"
      intro="Platformadan qanday foydalanish va qaysi qoidalarga amal qilish kerakligi haqida qisqa ko'rsatma."
      sections={sections}
    />
  );
}
