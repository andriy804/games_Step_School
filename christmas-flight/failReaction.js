export class FailReactionSystem {
  constructor(options = {}) {
    // Вікно часу для відстеження швидких спроб (за замовчуванням 60 секунд)
    this.rapidWindowMs = options.rapidWindowMs ?? 60_000;
    // Скільки невдач у межах вікна вважати «серією»
    this.rapidThreshold = options.rapidThreshold ?? 3;
    // За скільки секунд після старту провал вважається «миттєвим вильотом»
    this.instantFailSeconds = options.instantFailSeconds ?? 2;
    // Наскільки близько до рекорду має бути результат («майже рекорд»)
    this.nearBestDelta = options.nearBestDelta ?? 2;
    // Скільки очок/секунд вважати «хорошим/довгим забігом»
    this.goodRunScore = options.goodRunScore ?? 15;

    this.failTimestamps = [];
    this.lastPhraseByCategory = new Map();

    this.phrases = {
      instantFail: [
        "Ого, це був рекорд по швидкості розігріву — навіть сніг не встиг охолонути!",
        "Схоже, кнопка стрибка вирішила перевірити реакцію першою. Спробуємо ще раз спокійніше?",
        "Новорічний спринт почався надто бадьоро — давай зробимо дубль два."
      ],
      rapidStreak: [
        "Три спроби поспіль — це вже справжній марафон! Глибокий вдих, і наступний забіг точно піде плавніше.",
        "Кнопку перезапуску вже можна номінувати на MVP цього вечора. Ще один захід?",
        "Швидкий темп — це круто, але інколи краще зловити ритм. Погнали ще раз!"
      ],
      nearBest: [
        "Ой-ой, рекорд буквально махав рукою поруч! Ще трохи — і планка впаде.",
        "Дуже близько до найкращого результату! Такі забіги зазвичай означають, що форма вже є.",
        "Майже! Ще один чистий прохід — і буде новий особистий максимум."
      ],
      goodRun: [
        "Солідний політ! Святковий вайб тримався до останнього.",
        "Гарний темп — перешкоди довелося добряче постаратися, щоб зупинити тебе.",
        "Міцний забіг! Можна перевести подих і спробувати побити цей результат."
      ],
      general: [
        "Ну що ж, ялинка на місці, сніг іде — час для ще однієї спроби.",
        "Не той кут — не біда, траса нікуди не втекла.",
        "Маленька пауза, і знову в політ!"
      ]
    };
  }

  /**
   * Викликайте у момент завершення забігу (Game Over).
   * @param {Object} runStats
   * @param {number} runStats.score - очки за поточний забіг
   * @param {number} runStats.bestScore - особистий рекорд гравця (до оновлення або поточний)
   * @param {number} runStats.durationSec - тривалість забігу в секундах
   * @param {number} [runStats.nowMs] - опціонально час у мс (для тестів)
   * @returns {{ category: string, phrase: string, streakCount: number }}
   */
  onFail({ score = 0, bestScore = 0, durationSec = 0, nowMs = Date.now() }) {
    // 1. Оновлюємо історію спроб у заданому вікні часу
    this.failTimestamps = this.failTimestamps.filter(
      (ts) => nowMs - ts <= this.rapidWindowMs
    );
    this.failTimestamps.push(nowMs);

    const streakCount = this.failTimestamps.length;
    const isInstantFail = score <= 1 || durationSec <= this.instantFailSeconds;
    const isNearBest =
      bestScore > 0 && score < bestScore && bestScore - score <= this.nearBestDelta;
    const isGoodRun = score >= this.goodRunScore;

    // 2. Визначаємо пріоритет категорії
    let category = "general";
    if (isInstantFail) {
      category = "instantFail";
    } else if (streakCount >= this.rapidThreshold) {
      category = "rapidStreak";
    } else if (isNearBest) {
      category = "nearBest";
    } else if (isGoodRun) {
      category = "goodRun";
    }

    // 3. Беремо фразу з категорії так, щоб не повторювалась двічі підряд
    const phrase = this._pickUniquePhrase(category);

    return { category, phrase, streakCount };
  }

  /**
   * За потреби можна скинути лічильник швидких спроб (наприклад, після успішного рекорду).
   */
  resetStreak() {
    this.failTimestamps = [];
  }

  _pickUniquePhrase(category) {
    const list = this.phrases[category] || this.phrases.general;
    if (list.length === 1) return list[0];

    const lastUsed = this.lastPhraseByCategory.get(category);
    const candidates = list.filter((item) => item !== lastUsed);
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];

    this.lastPhraseByCategory.set(category, chosen);
    return chosen;
  }
}
