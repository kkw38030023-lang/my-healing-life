export default function Home() {
  return (
    <div className="min-h-screen bg-[#faf8f2] text-[#182b32]">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-5">
        <a href="#top" className="font-bold">나의 힐링 라이프</a>
        <nav aria-label="주요 메뉴" className="hidden gap-7 text-sm md:flex">
          <a href="#story">나의 이야기</a><a href="#story">좋아하는 것</a><a href="#story">여행과 카페</a>
        </nav>
      </header>
      <main id="top">
        <section className="mx-4 grid min-h-[480px] max-w-6xl content-center rounded-3xl bg-[#203934] px-7 py-16 text-white md:mx-auto md:px-16" style={{backgroundImage:"linear-gradient(90deg,#172b27 0%,#172b279c 55%,#172b2730 100%),url(https://images.unsplash.com/photo-1442512595331-e89e73853f31?auto=format&fit=crop&w=1600&q=80)",backgroundSize:"cover",backgroundPosition:"center"}}>
          <p className="mb-4 text-[#c5e7d8]">일상의 작은 행복을 모아</p>
          <h1 className="text-5xl font-bold leading-tight md:text-7xl">나의 힐링<br />라이프</h1>
          <p className="mt-5 text-base">[내용 입력 필요] · 소소한 일상 속에서 행복을 찾는 사람</p>
          <a href="#story" className="mt-9 w-fit rounded-full bg-[#c6e5d9] px-6 py-3 font-semibold text-[#182b32]">나의 일상 보기 ↓</a>
        </section>
        <section id="story" className="mx-auto max-w-6xl px-6 py-16"><h2 className="text-4xl font-bold">나의 이야기</h2><p className="mt-4">[내용 입력 필요]</p></section>
      </main>
    </div>
  );
}
