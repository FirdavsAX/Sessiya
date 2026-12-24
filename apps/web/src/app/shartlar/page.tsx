import type { Metadata } from 'next';
import { LegalPage, type LegalSection } from '../legal-page';

export const metadata: Metadata = { title: 'Foydalanish shartlari · Asosan' };

const sections: LegalSection[] = [
  {
    title: 'Umumiy qoidalar',
    items: [
      "Asosan — universitet talabalari uchun imtihonga tayyorlanish platformasi: savollar bazasi bo'yicha mashq, imtihon simulyatsiyasi, nazoratlar, natijalar va duel.",
      "Ro'yxatdan o'tishda «roziman» belgisini qo'yib, siz ushbu shartlar va Platforma qoidalarini qabul qilasiz. Rozi bo'lmasangiz, platformadan foydalanmang.",
      "Shartlar o'zgarishi mumkin. Muhim o'zgarishlar haqida platformada xabar beriladi; o'zgarishdan keyin foydalanishni davom ettirish yangi shartlarga rozilikni bildiradi.",
    ],
  },
  {
    title: 'Akkaunt',
    items: [
      'Platformaga faqat Telegram orqali kiriladi. Akkaunt Telegram akkauntingizga bog\'langan.',
      "Akkaunt shaxsiy: uni boshqalarga berish, sotish yoki birgalikda ishlatish mumkin emas. Bir vaqtda ko'pi bilan 3 ta qurilmada kirish mumkin; 4-qurilmadan kirilganda eng uzoq ishlatilmagan qurilma chiqariladi.",
      "Akkauntingizdagi barcha harakatlar uchun o'zingiz javobgarsiz. Begona qurilmada ishlagandan keyin «Chiqish» tugmasini bosing.",
      "Akkauntni o'chirish uchun administrator bilan bog'laning.",
    ],
  },
  {
    title: "Qanday ma'lumotlar saqlanadi",
    items: [
      "Telegram'dan: Telegram ID, foydalanuvchi nomi (username), ism va profil rasmi.",
      'Profildan: universitet, yo\'nalish, kurs va semestr.',
      "Platformadagi faoliyat: urinishlar, javoblar, natijalar, ballar, olingan fanlar va kirish sessiyalari.",
      "Bu ma'lumotlar faqat platforma ishlashi uchun (kirish, natijalar, reyting, olingan fanlar) ishlatiladi va uchinchi shaxslarga sotilmaydi. Reytingi yoqilgan nazoratda ismingiz, rasmingiz, balingiz va foizingiz shu nazorat qatnashchilariga ko'rinadi.",
    ],
  },
  {
    title: 'Olingan fanlar',
    items: [
      "Har bir fan alohida olinadi. Olingan fanga kirish muddatsiz.",
      "Fan administrator orqali yoki bir martalik faollashtirish kodi bilan ochiladi. Kod faqat o'z faniga tegishli va bir marta ishlaydi.",
      "Fan arxivlansa, unga kirish vaqtincha yopilishi mumkin; fan tiklanganda kirish qaytadi.",
    ],
  },
  {
    title: 'Savollar bazasi',
    items: [
      "Savollar bazasi ochiq ma'lumotlar asosida tayyorlangan va platformada tartiblangan holda taqdim etiladi.",
      "Savollar, javoblar va boshqa materiallar faqat shaxsiy tayyorgarlik uchun. Ularni nusxalash, tarqatish, sotish, ekran rasmi orqali ulashish yoki boshqa sayt va kanallarda joylash taqiqlanadi.",
      "Savollar bazasi imtihonga tayyorlanishga yordam beradi, lekin haqiqiy imtihondagi savollar va natijaga kafolat berilmaydi.",
      "Savolda xato topsangiz, administratorga xabar bering.",
    ],
  },
  {
    title: 'Javobgarlik va cheklovlar',
    items: [
      "Shartlar yoki Platforma qoidalari buzilsa, akkaunt ogohlantirishsiz bloklanishi yoki fanlarga kirish yopilishi mumkin.",
      "Platforma texnik ishlar yoki nosozliklar sababli vaqtincha ishlamasligi mumkin.",
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Foydalanish shartlari"
      intro="Ushbu shartlar Asosan platformasidan foydalanish tartibini belgilaydi."
      sections={sections}
    />
  );
}
