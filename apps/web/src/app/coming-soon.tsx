import styles from './student.module.css';

/** Arena and Reyting until their milestones (D61). */
export default function ComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <section className={styles.comingSoon}>
      <h1 className={styles.pageTitle}>{title}</h1>
      <p className={styles.subtitle}>{text}</p>
      <span className={`${styles.badge} ${styles.badge_accent}`}>Tez kunda</span>
    </section>
  );
}
