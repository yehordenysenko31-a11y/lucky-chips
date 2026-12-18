/**
 * Lucky Chips localization.
 *
 * LANGS order is STATIC by design: it must never be sorted, and the selected
 * language must never be moved to the top. The language picker renders this
 * array as-is; selection is shown with a checkmark/color only.
 *
 * Dictionary entries are stored as one row per key:
 *   [key, ru, en, uk, de, es, fr, tr, kk, pl, pt]
 * which structurally guarantees every language has every key.
 */

export const LANGS = [
  { code: "ru", name: "Русский", flag: "🇷🇺" },
  { code: "en", name: "English", flag: "🇬🇧" },
  { code: "uk", name: "Українська", flag: "🇺🇦" },
  { code: "de", name: "Deutsch", flag: "🇩🇪" },
  { code: "es", name: "Español", flag: "🇪🇸" },
  { code: "fr", name: "Français", flag: "🇫🇷" },
  { code: "tr", name: "Türkçe", flag: "🇹🇷" },
  { code: "kk", name: "Қазақша", flag: "🇰🇿" },
  { code: "pl", name: "Polski", flag: "🇵🇱" },
  { code: "pt", name: "Português", flag: "🇧🇷" },
] as const;

export type Lang = (typeof LANGS)[number]["code"];

/** Detect the UI language from a Telegram language_code (e.g. "ru", "en-US"). */
export function detectLang(telegramLanguageCode?: string): Lang {
  if (!telegramLanguageCode) return "en";
  const base = telegramLanguageCode.toLowerCase().split(/[-_]/)[0];
  const alias: Record<string, Lang> = { be: "ru", ua: "uk", kz: "kk" };
  if (alias[base]) return alias[base];
  const found = LANGS.find((l) => l.code === base);
  return found ? found.code : "en";
}

type Entry = readonly [
  key: string,
  ru: string,
  en: string,
  uk: string,
  de: string,
  es: string,
  fr: string,
  tr: string,
  kk: string,
  pl: string,
  pt: string,
];

const ENTRIES: Entry[] = [
  // ---- Navigation ----
  ["nav.games", "Игры", "Games", "Ігри", "Spiele", "Juegos", "Jeux", "Oyunlar", "Ойындар", "Gry", "Jogos"],
  ["nav.shop", "Магазин", "Shop", "Магазин", "Shop", "Tienda", "Boutique", "Mağaza", "Дүкен", "Sklep", "Loja"],
  ["nav.character", "Персонаж", "Character", "Персонаж", "Charakter", "Personaje", "Personnage", "Karakter", "Кейіпкер", "Postać", "Personagem"],
  ["nav.friends", "Друзья", "Friends", "Друзі", "Freunde", "Amigos", "Amis", "Arkadaşlar", "Достар", "Znajomi", "Amigos"],
  ["nav.activities", "Активности", "Activities", "Активності", "Aktivitäten", "Actividades", "Activités", "Etkinlikler", "Белсенділік", "Aktywności", "Atividades"],
  ["nav.profile", "Профиль", "Profile", "Профіль", "Profil", "Perfil", "Profil", "Profil", "Профиль", "Profil", "Perfil"],
  ["nav.quests", "Квесты", "Quests", "Квести", "Quests", "Misiones", "Quêtes", "Görevler", "Тапсырмалар", "Zadania", "Missões"],
  ["nav.path", "Путь игрока", "Player Path", "Шлях гравця", "Spielerpfad", "Camino del jugador", "Parcours du joueur", "Oyuncu Yolu", "Ойыншы жолы", "Ścieżka gracza", "Caminho do Jogador"],
  ["nav.settings", "Настройки", "Settings", "Налаштування", "Einstellungen", "Ajustes", "Paramètres", "Ayarlar", "Параметрлер", "Ustawienia", "Configurações"],

  // ---- Header ----
  ["header.level", "Уровень {level}", "Level {level}", "Рівень {level}", "Level {level}", "Nivel {level}", "Niveau {level}", "Seviye {level}", "Деңгей {level}", "Poziom {level}", "Nível {level}"],
  ["header.chips", "Фишки", "Chips", "Фішки", "Chips", "Fichas", "Jetons", "Fişler", "Фишкалар", "Żetony", "Fichas"],
  ["header.pearls", "Жемчужины", "Pearls", "Перлини", "Perlen", "Perlas", "Perles", "İnciler", "Інжулер", "Perły", "Pérolas"],
  ["header.dailyBonus", "Ежедневный бонус", "Daily bonus", "Щоденний бонус", "Täglicher Bonus", "Bono diario", "Bonus quotidien", "Günlük bonus", "Күнделікті бонус", "Bonus dzienny", "Bônus diário"],
  ["header.bonusReady", "Бонус готов: +{amount} фишек", "Bonus ready: +{amount} chips", "Бонус готовий: +{amount} фішок", "Bonus bereit: +{amount} Chips", "Bono listo: +{amount} fichas", "Bonus prêt : +{amount} jetons", "Bonus hazır: +{amount} fiş", "Бонус дайын: +{amount} фишка", "Bonus gotowy: +{amount} żetonów", "Bônus pronto: +{amount} fichas"],
  ["header.settings", "Настройки", "Settings", "Налаштування", "Einstellungen", "Ajustes", "Paramètres", "Ayarlar", "Параметрлер", "Ustawienia", "Configurações"],

  // ---- Common ----
  ["common.play", "Играть", "Play", "Грати", "Spielen", "Jugar", "Jouer", "Oyna", "Ойнау", "Graj", "Jogar"],
  ["common.bet", "Ставка", "Bet", "Ставка", "Einsatz", "Apuesta", "Mise", "Bahis", "Тігім", "Zakład", "Aposta"],
  ["common.win", "Выигрыш", "Win", "Виграш", "Gewinn", "Ganancia", "Gain", "Kazanç", "Ұтыс", "Wygrana", "Ganho"],
  ["common.lose", "Проигрыш", "Loss", "Програш", "Verlust", "Pérdida", "Perte", "Kayıp", "Ұтылыс", "Przegrana", "Perda"],
  ["common.balance", "Баланс", "Balance", "Баланс", "Guthaben", "Saldo", "Solde", "Bakiye", "Теңгерім", "Saldo", "Saldo"],
  ["common.back", "Назад", "Back", "Назад", "Zurück", "Atrás", "Retour", "Geri", "Артқа", "Wstecz", "Voltar"],
  ["common.close", "Закрыть", "Close", "Закрити", "Schließen", "Cerrar", "Fermer", "Kapat", "Жабу", "Zamknij", "Fechar"],
  ["common.cancel", "Отмена", "Cancel", "Скасувати", "Abbrechen", "Cancelar", "Annuler", "İptal", "Болдырмау", "Anuluj", "Cancelar"],
  ["common.confirm", "Подтвердить", "Confirm", "Підтвердити", "Bestätigen", "Confirmar", "Confirmer", "Onayla", "Растау", "Potwierdź", "Confirmar"],
  ["common.save", "Сохранить", "Save", "Зберегти", "Speichern", "Guardar", "Enregistrer", "Kaydet", "Сақтау", "Zapisz", "Salvar"],
  ["common.search", "Поиск", "Search", "Пошук", "Suche", "Buscar", "Rechercher", "Ara", "Іздеу", "Szukaj", "Buscar"],
  ["common.loading", "Загрузка…", "Loading…", "Завантаження…", "Laden…", "Cargando…", "Chargement…", "Yükleniyor…", "Жүктелуде…", "Ładowanie…", "Carregando…"],
  ["common.error", "Ошибка", "Error", "Помилка", "Fehler", "Error", "Erreur", "Hata", "Қате", "Błąd", "Erro"],
  ["common.online", "В сети", "Online", "В мережі", "Online", "En línea", "En ligne", "Çevrimiçi", "Желіде", "Online", "Online"],
  ["common.offline", "Не в сети", "Offline", "Не в мережі", "Offline", "Sin conexión", "Hors ligne", "Çevrimdışı", "Желіде емес", "Offline", "Offline"],
  ["common.friends", "Друзья", "Friends", "Друзі", "Freunde", "Amigos", "Amis", "Arkadaşlar", "Достар", "Znajomi", "Amigos"],
  ["common.invite", "Пригласить", "Invite", "Запросити", "Einladen", "Invitar", "Inviter", "Davet et", "Шақыру", "Zaproś", "Convidar"],
  ["common.join", "Присоединиться", "Join", "Приєднатися", "Beitreten", "Unirse", "Rejoindre", "Katıl", "Қосылу", "Dołącz", "Entrar"],
  ["common.create", "Создать", "Create", "Створити", "Erstellen", "Crear", "Créer", "Oluştur", "Жасау", "Utwórz", "Criar"],
  ["common.leave", "Покинуть", "Leave", "Покинути", "Verlassen", "Salir", "Quitter", "Ayrıl", "Шығу", "Opuść", "Sair"],
  ["common.start", "Старт", "Start", "Старт", "Start", "Iniciar", "Commencer", "Başla", "Бастау", "Start", "Iniciar"],
  ["common.stop", "Стоп", "Stop", "Стоп", "Stopp", "Detener", "Arrêter", "Durdur", "Тоқтату", "Stop", "Parar"],
  ["common.auto", "Авто", "Auto", "Авто", "Auto", "Auto", "Auto", "Otomatik", "Авто", "Auto", "Auto"],
  ["common.total", "Итого", "Total", "Разом", "Gesamt", "Total", "Total", "Toplam", "Барлығы", "Razem", "Total"],
  ["common.history", "История", "History", "Історія", "Verlauf", "Historial", "Historique", "Geçmiş", "Тарих", "Historia", "Histórico"],
  ["common.rules", "Правила", "Rules", "Правила", "Regeln", "Reglas", "Règles", "Kurallar", "Ережелер", "Zasady", "Regras"],
  ["common.payout", "Выплата", "Payout", "Виплата", "Auszahlung", "Pago", "Paiement", "Ödeme", "Төлем", "Wypłata", "Pagamento"],
  ["common.multiplier", "Множитель", "Multiplier", "Множник", "Multiplikator", "Multiplicador", "Multiplicateur", "Çarpan", "Көбейткіш", "Mnożnik", "Multiplicador"],
  ["common.probability", "Вероятность", "Probability", "Ймовірність", "Wahrscheinlichkeit", "Probabilidad", "Probabilité", "Olasılık", "Ықтималдық", "Prawdopodobieństwo", "Probabilidade"],
  ["common.rtp", "RTP", "RTP", "RTP", "RTP", "RTP", "RTP", "RTP", "RTP", "RTP", "RTP"],
  ["common.yes", "Да", "Yes", "Так", "Ja", "Sí", "Oui", "Evet", "Иә", "Tak", "Sim"],
  ["common.no", "Нет", "No", "Ні", "Nein", "No", "Non", "Hayır", "Жоқ", "Nie", "Não"],
  ["common.next", "Далее", "Next", "Далі", "Weiter", "Siguiente", "Suivant", "İleri", "Келесі", "Dalej", "Próximo"],
  ["common.previous", "Назад", "Previous", "Попереднє", "Zurück", "Anterior", "Précédent", "Önceki", "Алдыңғы", "Poprzednie", "Anterior"],
  ["common.all", "Все", "All", "Всі", "Alle", "Todos", "Tous", "Tümü", "Барлығы", "Wszystkie", "Todos"],
  ["common.favorites", "Избранное", "Favorites", "Обране", "Favoriten", "Favoritos", "Favoris", "Favoriler", "Таңдаулылар", "Ulubione", "Favoritos"],
  ["common.recent", "Недавние", "Recent", "Нещодавні", "Zuletzt gespielt", "Recientes", "Récents", "Son oynananlar", "Соңғы ойындар", "Ostatnie", "Recentes"],
  ["common.cashOut", "Забрать выигрыш", "Cash out", "Забрати виграш", "Gewinn abholen", "Retirar ganancia", "Encaisser", "Kazancı al", "Ұтысты алу", "Wypłać wygraną", "Retirar ganho"],
  ["common.playersOnline", "Игроков онлайн: {count}", "Players online: {count}", "Гравців онлайн: {count}", "Spieler online: {count}", "Jugadores en línea: {count}", "Joueurs en ligne : {count}", "Çevrimiçi oyuncu: {count}", "Онлайн ойыншылар: {count}", "Graczy online: {count}", "Jogadores online: {count}"],

  // ---- Games ----
  ["game.poker", "Покер", "Poker", "Покер", "Poker", "Póker", "Poker", "Poker", "Покер", "Poker", "Pôquer"],
  ["game.pokerSub", "Texas Hold'em · против ботов и игроков", "Texas Hold'em · vs bots and players", "Texas Hold'em · проти ботів і гравців", "Texas Hold'em · gegen Bots und Spieler", "Texas Hold'em · contra bots y jugadores", "Texas Hold'em · contre des bots et des joueurs", "Texas Hold'em · botlara ve oyunculara karşı", "Texas Hold'em · боттар мен ойыншыларға қарсы", "Texas Hold'em · przeciw botom i graczom", "Texas Hold'em · contra bots e jogadores"],
  ["game.blackjack", "Блэкджек", "Blackjack", "Блекджек", "Blackjack", "Blackjack", "Blackjack", "Blackjack", "Блэкджек", "Blackjack", "Blackjack"],
  ["game.blackjackSub", "6 колод · 3:2 · сплит", "6 decks · 3:2 · split", "6 колод · 3:2 · спліт", "6 Decks · 3:2 · Split", "6 mazos · 3:2 · dividir", "6 jeux · 3:2 · split", "6 deste · 3:2 · split", "6 колода · 3:2 · сплит", "6 talii · 3:2 · split", "6 baralhos · 3:2 · split"],
  ["game.roulette", "Рулетка", "Roulette", "Рулетка", "Roulette", "Ruleta", "Roulette", "Rulet", "Рулетка", "Ruletka", "Roleta"],
  ["game.rouletteSub", "Европейская · все виды ставок", "European · all bet types", "Європейська · всі види ставок", "Europäisch · alle Wettarten", "Europea · todo tipo de apuestas", "Européenne · tous les types de mises", "Avrupa · tüm bahis türleri", "Еуропалық · барлық тігім түрлері", "Europejska · wszystkie rodzaje zakładów", "Europeia · todos os tipos de aposta"],
  ["game.slots", "Слоты", "Slots", "Слоти", "Slots", "Tragaperras", "Machines à sous", "Slotlar", "Слоттар", "Automaty", "Caça-níqueis"],
  ["game.slotsSub", "Gold Seven · рычаг и автоспин", "Gold Seven · lever and autospin", "Gold Seven · важіль та автоспін", "Gold Seven · Hebel und Autospin", "Gold Seven · palanca y giro automático", "Gold Seven · levier et rotation auto", "Gold Seven · kol ve otomatik çevirme", "Gold Seven · тұтқа және автоспин", "Gold Seven · dźwignia i autospin", "Gold Seven · alavanca e giro automático"],
  ["game.mines", "Мины", "Mines", "Міни", "Minen", "Minas", "Mines", "Mayınlar", "Миналар", "Miny", "Minas"],
  ["game.minesSub", "5×5 · растущий множитель", "5×5 · growing multiplier", "5×5 · зростаючий множник", "5×5 · wachsender Multiplikator", "5×5 · multiplicador creciente", "5×5 · multiplicateur croissant", "5×5 · artan çarpan", "5×5 · өсетін көбейткіш", "5×5 · rosnący mnożnik", "5×5 · multiplicador crescente"],
  ["game.dice", "Кости", "Dice", "Кістки", "Würfel", "Dados", "Dés", "Zarlar", "Сүйектер", "Kości", "Dados"],
  ["game.diceSub", "Выше или ниже цели", "Over or under the target", "Вище або нижче цілі", "Über oder unter dem Ziel", "Mayor o menor que el objetivo", "Au-dessus ou en dessous de la cible", "Hedefin üstü veya altı", "Мақсаттан жоғары немесе төмен", "Powyżej lub poniżej celu", "Acima ou abaixo do alvo"],
  ["game.coin", "Орёл и решка", "Coin Flip", "Орел і решка", "Münzwurf", "Cara o cruz", "Pile ou face", "Yazı tura", "Тиын лақтыру", "Orzeł i reszka", "Cara ou coroa"],
  ["game.coinSub", "Золотая монета · ×1.94", "Golden coin · ×1.94", "Золота монета · ×1.94", "Goldmünze · ×1.94", "Moneda de oro · ×1.94", "Pièce en or · ×1.94", "Altın para · ×1.94", "Алтын тиын · ×1.94", "Złota moneta · ×1.94", "Moeda de ouro · ×1.94"],
  ["game.plinko", "Плинко", "Plinko", "Плінко", "Plinko", "Plinko", "Plinko", "Plinko", "Плинко", "Plinko", "Plinko"],
  ["game.plinkoSub", "8–16 рядов · непрерывный запуск", "8–16 rows · continuous drops", "8–16 рядів · безперервний запуск", "8–16 Reihen · Dauerwurf", "8–16 filas · lanzamientos continuos", "8–16 rangées · lancers continus", "8–16 sıra · sürekli atış", "8–16 қатар · үздіксіз тастау", "8–16 rzędów · ciągłe zrzuty", "8–16 fileiras · lançamentos contínuos"],
  ["game.hilo", "Выше или ниже", "Hi-Lo", "Вище або нижче", "Höher oder niedriger", "Mayor o menor", "Plus haut ou plus bas", "Yüksek veya düşük", "Жоғары немесе төмен", "Wyżej czy niżej", "Maior ou menor"],
  ["game.hiloSub", "Угадай следующую карту", "Guess the next card", "Вгадай наступну карту", "Errate die nächste Karte", "Adivina la siguiente carta", "Devinez la carte suivante", "Sonraki kartı tahmin et", "Келесі картаны тап", "Zgadnij następną kartę", "Adivinhe a próxima carta"],
  ["game.keno", "Кено", "Keno", "Кено", "Keno", "Keno", "Keno", "Keno", "Кено", "Keno", "Keno"],
  ["game.kenoSub", "Выбери числа от 1 до 80", "Pick numbers from 1 to 80", "Обери числа від 1 до 80", "Wähle Zahlen von 1 bis 80", "Elige números del 1 al 80", "Choisissez des numéros de 1 à 80", "1'den 80'e kadar sayı seç", "1-ден 80-ге дейін сан таңда", "Wybierz liczby od 1 do 80", "Escolha números de 1 a 80"],
  ["game.scratch", "Скретч-карты", "Scratch Cards", "Скретч-картки", "Rubbellose", "Tarjetas para rascar", "Cartes à gratter", "Kazınan kartlar", "Скретч-карталар", "Zdrapki", "Raspadinhas"],
  ["game.scratchSub", "Сотри защитный слой пальцем", "Scratch the coating with your finger", "Зітри захисний шар пальцем", "Rubbele die Schicht mit dem Finger ab", "Rasca la capa con el dedo", "Grattez la couche avec le doigt", "Kaplamayı parmağınla kazı", "Қорғаныс қабатын саусағыңмен өшір", "Zetrzyj warstwę palcem", "Raspe a camada com o dedo"],
  ["game.wheel", "Колесо фортуны", "Fortune Wheel", "Колесо фортуни", "Glücksrad", "Rueda de la fortuna", "Roue de la fortune", "Şans çarkı", "Бақыт дөңгелегі", "Koło fortuny", "Roda da fortuna"],
  ["game.wheelSub", "Бесплатные вращения за активность", "Free spins for being active", "Безкоштовні обертання за активність", "Gratisdrehungen für Aktivität", "Giros gratis por actividad", "Rotations gratuites pour votre activité", "Aktivite için ücretsiz çevirme", "Белсенділік үшін тегін айналдыру", "Darmowe obroty za aktywność", "Giros grátis por atividade"],
  ["game.tournament", "Турниры", "Tournaments", "Турніри", "Turniere", "Torneos", "Tournois", "Turnuvalar", "Турнирлер", "Turnieje", "Torneios"],
  ["game.tournamentSub", "15 минут · турнирные фишки", "15 minutes · tournament chips", "15 хвилин · турнірні фішки", "15 Minuten · Turnierchips", "15 minutos · fichas de torneo", "15 minutes · jetons de tournoi", "15 dakika · turnuva fişleri", "15 минут · турнир фишкалары", "15 minut · żetony turniejowe", "15 minutos · fichas de torneio"],

  // ---- Poker ----
  ["poker.fold", "Фолд", "Fold", "Фолд", "Fold", "Retirarse", "Se coucher", "Pas", "Фолд", "Fold", "Desistir"],
  ["poker.check", "Чек", "Check", "Чек", "Check", "Pasar", "Check", "Check", "Чек", "Check", "Check"],
  ["poker.call", "Колл {amount}", "Call {amount}", "Кол {amount}", "Call {amount}", "Igualar {amount}", "Suivre {amount}", "Gör {amount}", "Колл {amount}", "Call {amount}", "Pagar {amount}"],
  ["poker.raise", "Рейз", "Raise", "Рейз", "Raise", "Subir", "Relancer", "Yükselt", "Рейз", "Raise", "Aumentar"],
  ["poker.allin", "Олл-ин", "All-in", "Олл-ін", "All-in", "All-in", "All-in", "All-in", "Олл-ин", "All-in", "All-in"],
  ["poker.pot", "Банк: {amount}", "Pot: {amount}", "Банк: {amount}", "Pot: {amount}", "Bote: {amount}", "Pot : {amount}", "Banka: {amount}", "Банк: {amount}", "Pula: {amount}", "Pote: {amount}"],
  ["poker.dealer", "Дилер", "Dealer", "Дилер", "Dealer", "Crupier", "Croupier", "Krupiye", "Дилер", "Dealer", "Dealer"],
  ["poker.blinds", "Блайнды {small}/{big}", "Blinds {small}/{big}", "Блайнди {small}/{big}", "Blinds {small}/{big}", "Ciegas {small}/{big}", "Blindes {small}/{big}", "Blindlar {small}/{big}", "Блайндтар {small}/{big}", "Blindzy {small}/{big}", "Blinds {small}/{big}"],
  ["poker.yourTurn", "Ваш ход", "Your turn", "Ваш хід", "Du bist dran", "Tu turno", "À vous de jouer", "Sıra sende", "Сіздің кезегіңіз", "Twoja kolej", "Sua vez"],
  ["poker.hand", "Раздача №{number}", "Hand #{number}", "Роздача №{number}", "Hand Nr. {number}", "Mano n.º {number}", "Main n°{number}", "El #{number}", "Тарату №{number}", "Rozdanie nr {number}", "Mão nº {number}"],
  ["poker.stack", "Стек: {amount}", "Stack: {amount}", "Стек: {amount}", "Stack: {amount}", "Stack: {amount}", "Tapis : {amount}", "Stack: {amount}", "Стек: {amount}", "Stack: {amount}", "Stack: {amount}"],
  ["poker.buyIn", "Вход за стол", "Buy-in", "Вхід за стіл", "Buy-in", "Entrada", "Cave", "Masaya giriş", "Үстелге кіру", "Buy-in", "Buy-in"],
  ["poker.smallBlind", "Малый блайнд", "Small blind", "Малий блайнд", "Small Blind", "Ciega pequeña", "Petite blinde", "Küçük blind", "Кіші блайнд", "Mały blind", "Small blind"],
  ["poker.bigBlind", "Большой блайнд", "Big blind", "Великий блайнд", "Big Blind", "Ciega grande", "Grosse blinde", "Büyük blind", "Үлкен блайнд", "Duży blind", "Big blind"],
  ["poker.waitingPlayers", "Ожидание игроков…", "Waiting for players…", "Очікування гравців…", "Warten auf Spieler…", "Esperando jugadores…", "En attente de joueurs…", "Oyuncular bekleniyor…", "Ойыншылар күтілуде…", "Oczekiwanie na graczy…", "Aguardando jogadores…"],
  ["poker.leaveConfirm", "Покинуть стол? Текущая рука будет сброшена, фишки в банке останутся в раздаче.", "Leave the table? Your current hand will be folded and chips in the pot stay in the hand.", "Покинути стіл? Поточну руку буде скинуто, фішки в банку залишаться в роздачі.", "Tisch verlassen? Deine aktuelle Hand wird gefoldet, Chips im Pot bleiben in der Hand.", "¿Salir de la mesa? Tu mano actual se retirará y las fichas del bote quedarán en la mano.", "Quitter la table ? Votre main actuelle sera couchée et les jetons du pot resteront dans la main.", "Masadan ayrıl? Mevcut elin pas geçilecek, bankadaki fişler elde kalacak.", "Үстелден шығу керек пе? Ағымдағы қол тасталады, банктегі фишкалар таратуда қалады.", "Opuścić stół? Bieżąca ręka zostanie spasowana, a żetony w puli zostaną w rozdaniu.", "Sair da mesa? Sua mão atual será desistida e as fichas do pote ficarão na mão."],
  ["poker.combinations", "Комбинации", "Hand rankings", "Комбінації", "Handkombinationen", "Combinaciones", "Combinaisons", "Kombinasyonlar", "Комбинациялар", "Układy kart", "Combinações"],

  // ---- Roulette ----
  ["roulette.wheel", "Колесо", "Wheel", "Колесо", "Rad", "Rueda", "Roue", "Çark", "Дөңгелек", "Koło", "Roda"],
  ["roulette.table", "Стол", "Table", "Стіл", "Tisch", "Mesa", "Table", "Masa", "Үстел", "Stół", "Mesa"],
  ["roulette.red", "Красное", "Red", "Червоне", "Rot", "Rojo", "Rouge", "Kırmızı", "Қызыл", "Czerwone", "Vermelho"],
  ["roulette.black", "Чёрное", "Black", "Чорне", "Schwarz", "Negro", "Noir", "Siyah", "Қара", "Czarne", "Preto"],
  ["roulette.even", "Чёт", "Even", "Парне", "Gerade", "Par", "Pair", "Çift", "Жұп", "Parzyste", "Par"],
  ["roulette.odd", "Нечет", "Odd", "Непарне", "Ungerade", "Impar", "Impair", "Tek", "Тақ", "Nieparzyste", "Ímpar"],
  ["roulette.dozen", "Дюжина", "Dozen", "Дюжина", "Dutzend", "Docena", "Douzaine", "Düzine", "Ондық", "Tuzin", "Dúzia"],
  ["roulette.column", "Колонка", "Column", "Колонка", "Kolonne", "Columna", "Colonne", "Sütun", "Баған", "Kolumna", "Coluna"],
  ["roulette.straight", "Число", "Straight", "Число", "Plein", "Pleno", "Plein", "Tek sayı", "Сан", "Liczba", "Número"],
  ["roulette.split", "Сплит", "Split", "Спліт", "Split", "Caballo", "Cheval", "Split", "Сплит", "Split", "Split"],
  ["roulette.street", "Стрит", "Street", "Стріт", "Street", "Transversal", "Transversale", "Street", "Стрит", "Street", "Street"],
  ["roulette.corner", "Корнер", "Corner", "Корнер", "Corner", "Cuadro", "Carré", "Corner", "Корнер", "Corner", "Corner"],
  ["roulette.sixline", "Сикслайн", "Six line", "Сікслайн", "Sixline", "Seisena", "Sixain", "Sixline", "Сикслайн", "Sixline", "Sixline"],
  ["roulette.spin", "Крутить", "Spin", "Крутити", "Drehen", "Girar", "Lancer", "Çevir", "Айналдыру", "Zakręć", "Girar"],
  ["roulette.clear", "Очистить", "Clear", "Очистити", "Löschen", "Limpiar", "Effacer", "Temizle", "Тазалау", "Wyczyść", "Limpar"],
  ["roulette.undo", "Отменить", "Undo", "Скасувати", "Rückgängig", "Deshacer", "Annuler", "Geri al", "Болдырмау", "Cofnij", "Desfazer"],
  ["roulette.repeat", "Повторить", "Repeat", "Повторити", "Wiederholen", "Repetir", "Répéter", "Tekrarla", "Қайталау", "Powtórz", "Repetir"],
  ["roulette.double", "Удвоить", "Double", "Подвоїти", "Verdoppeln", "Doblar", "Doubler", "İkiye katla", "Екі еселеу", "Podwój", "Dobrar"],
  ["roulette.winningNumber", "Выпало число {number}", "Winning number {number}", "Випало число {number}", "Gewinnzahl {number}", "Número ganador {number}", "Numéro gagnant {number}", "Kazanan sayı {number}", "Шыққан сан {number}", "Wygrywająca liczba {number}", "Número vencedor {number}"],
  ["roulette.placeBets", "Сделайте ставки", "Place your bets", "Зробіть ставки", "Platziert eure Einsätze", "Hagan sus apuestas", "Faites vos jeux", "Bahislerinizi yapın", "Тігім жасаңыз", "Stawiajcie zakłady", "Façam suas apostas"],

  // ---- Registration ----
  ["reg.welcome", "Добро пожаловать в Lucky Chips", "Welcome to Lucky Chips", "Ласкаво просимо до Lucky Chips", "Willkommen bei Lucky Chips", "Bienvenido a Lucky Chips", "Bienvenue sur Lucky Chips", "Lucky Chips'e hoş geldiniz", "Lucky Chips-ке қош келдіңіз", "Witaj w Lucky Chips", "Bem-vindo ao Lucky Chips"],
  ["reg.welcomeSub", "Социальное казино на виртуальные фишки. Без реальных денег и вывода средств.", "A social casino with virtual chips. No real money, no cash-outs.", "Соціальне казино на віртуальні фішки. Без реальних грошей і виведення коштів.", "Ein Social Casino mit virtuellen Chips. Kein Echtgeld, keine Auszahlungen.", "Un casino social con fichas virtuales. Sin dinero real ni retiros.", "Un casino social en jetons virtuels. Pas d'argent réel, pas de retraits.", "Sanal fişlerle sosyal kumarhane. Gerçek para ve çekim yok.", "Виртуалды фишкалармен әлеуметтік казино. Нақты ақша және шығару жоқ.", "Kasyno społecznościowe na wirtualne żetony. Bez prawdziwych pieniędzy i wypłat.", "Um cassino social com fichas virtuais. Sem dinheiro real e sem saques."],
  ["reg.chooseLanguage", "Выберите язык", "Choose your language", "Оберіть мову", "Wähle deine Sprache", "Elige tu idioma", "Choisissez votre langue", "Dilini seç", "Тілді таңдаңыз", "Wybierz język", "Escolha seu idioma"],
  ["reg.ageConfirm", "Мне есть 18 лет", "I am 18 or older", "Мені є 18 років", "Ich bin 18 oder älter", "Tengo 18 años o más", "J'ai 18 ans ou plus", "18 yaşında veya daha büyüğüm", "Мен 18 жастамын немесе үлкенмін", "Mam 18 lat lub więcej", "Tenho 18 anos ou mais"],
  ["reg.acceptRules", "Я принимаю правила игры", "I accept the game rules", "Я приймаю правила гри", "Ich akzeptiere die Spielregeln", "Acepto las reglas del juego", "J'accepte les règles du jeu", "Oyun kurallarını kabul ediyorum", "Ойын ережелерін қабылдаймын", "Akceptuję zasady gry", "Aceito as regras do jogo"],
  ["reg.nickname", "Игровой никнейм", "Player nickname", "Ігровий нікнейм", "Spielername", "Apodo de jugador", "Pseudo du joueur", "Oyuncu adı", "Ойыншы лақап аты", "Nazwa gracza", "Apelido do jogador"],
  ["reg.nicknameHint", "3–16 символов: буквы, цифры и подчёркивание", "3–16 characters: letters, digits and underscore", "3–16 символів: літери, цифри та підкреслення", "3–16 Zeichen: Buchstaben, Ziffern und Unterstrich", "3–16 caracteres: letras, dígitos y guion bajo", "3 à 16 caractères : lettres, chiffres et underscore", "3–16 karakter: harf, rakam ve alt çizgi", "3–16 таңба: әріптер, сандар және астын сызу", "3–16 znaków: litery, cyfry i podkreślenie", "3–16 caracteres: letras, dígitos e sublinhado"],
  ["reg.country", "Страна проживания", "Country of residence", "Країна проживання", "Wohnsitzland", "País de residencia", "Pays de résidence", "Yaşadığınız ülke", "Тұратын ел", "Kraj zamieszkania", "País de residência"],
  ["reg.searchCountry", "Поиск страны", "Search country", "Пошук країни", "Land suchen", "Buscar país", "Rechercher un pays", "Ülke ara", "Ел іздеу", "Szukaj kraju", "Buscar país"],
  ["reg.createCharacter", "Создание персонажа", "Create your character", "Створення персонажа", "Charakter erstellen", "Crea tu personaje", "Créez votre personnage", "Karakterini oluştur", "Кейіпкер жасау", "Stwórz postać", "Crie seu personagem"],
  ["reg.appearance", "Внешность", "Appearance", "Зовнішність", "Aussehen", "Apariencia", "Apparence", "Görünüm", "Сыртқы келбет", "Wygląd", "Aparência"],
  ["reg.random", "Случайно", "Random", "Випадково", "Zufällig", "Aleatorio", "Aléatoire", "Rastgele", "Кездейсоқ", "Losowo", "Aleatório"],
  ["reg.finish", "Завершить регистрацию", "Finish registration", "Завершити реєстрацію", "Registrierung abschließen", "Terminar registro", "Terminer l'inscription", "Kaydı tamamla", "Тіркеуді аяқтау", "Zakończ rejestrację", "Concluir registro"],
  ["reg.yourId", "Ваш игровой ID: {id}", "Your player ID: {id}", "Ваш ігровий ID: {id}", "Deine Spieler-ID: {id}", "Tu ID de jugador: {id}", "Votre ID de joueur : {id}", "Oyuncu ID'n: {id}", "Сіздің ойыншы ID: {id}", "Twoje ID gracza: {id}", "Seu ID de jogador: {id}"],

  // ---- Friends & chat ----
  ["friends.addFriend", "Добавить в друзья", "Add friend", "Додати в друзі", "Freund hinzufügen", "Añadir amigo", "Ajouter un ami", "Arkadaş ekle", "Дос қосу", "Dodaj znajomego", "Adicionar amigo"],
  ["friends.requests", "Заявки в друзья", "Friend requests", "Заявки в друзі", "Freundschaftsanfragen", "Solicitudes de amistad", "Demandes d'amis", "Arkadaşlık istekleri", "Достық сұраулары", "Zaproszenia do znajomych", "Solicitações de amizade"],
  ["friends.blocked", "Заблокированные", "Blocked users", "Заблоковані", "Blockierte Nutzer", "Usuarios bloqueados", "Utilisateurs bloqués", "Engellenen kullanıcılar", "Бұғатталғандар", "Zablokowani", "Usuários bloqueados"],
  ["friends.removeFriend", "Удалить из друзей", "Remove friend", "Видалити з друзів", "Freund entfernen", "Eliminar amigo", "Retirer l'ami", "Arkadaşı kaldır", "Досты жою", "Usuń znajomego", "Remover amigo"],
  ["friends.block", "Заблокировать", "Block", "Заблокувати", "Blockieren", "Bloquear", "Bloquer", "Engelle", "Бұғаттау", "Zablokuj", "Bloquear"],
  ["friends.unblock", "Разблокировать", "Unblock", "Розблокувати", "Entsperren", "Desbloquear", "Débloquer", "Engeli kaldır", "Бұғатты ашу", "Odblokuj", "Desbloquear"],
  ["friends.searchById", "Поиск по игровому ID", "Search by player ID", "Пошук за ігровим ID", "Suche per Spieler-ID", "Buscar por ID de jugador", "Rechercher par ID de joueur", "Oyuncu ID'si ile ara", "Ойыншы ID бойынша іздеу", "Szukaj po ID gracza", "Buscar por ID de jogador"],
  ["chat.sendMessage", "Отправить сообщение", "Send message", "Надіслати повідомлення", "Nachricht senden", "Enviar mensaje", "Envoyer un message", "Mesaj gönder", "Хабарлама жіберу", "Wyślij wiadomość", "Enviar mensagem"],
  ["chat.messagePlaceholder", "Напишите сообщение…", "Type a message…", "Напишіть повідомлення…", "Nachricht schreiben…", "Escribe un mensaje…", "Écrivez un message…", "Mesaj yaz…", "Хабарлама жазыңыз…", "Napisz wiadomość…", "Digite uma mensagem…"],
  ["chat.typing", "{name} печатает…", "{name} is typing…", "{name} друкує…", "{name} schreibt…", "{name} está escribiendo…", "{name} écrit…", "{name} yazıyor…", "{name} жазып жатыр…", "{name} pisze…", "{name} está digitando…"],
  ["chat.quickPhrases", "Быстрые фразы", "Quick phrases", "Швидкі фрази", "Schnellphrasen", "Frases rápidas", "Phrases rapides", "Hızlı ifadeler", "Жылдам фразалар", "Szybkie frazy", "Frases rápidas"],
  ["chat.reactions", "Реакции", "Reactions", "Реакції", "Reaktionen", "Reacciones", "Réactions", "Tepkiler", "Реакциялар", "Reakcje", "Reações"],
  ["chat.report", "Пожаловаться", "Report", "Поскаржитися", "Melden", "Denunciar", "Signaler", "Şikayet et", "Шағымдану", "Zgłoś", "Denunciar"],
  ["chat.general", "Общий чат", "General chat", "Загальний чат", "Allgemeiner Chat", "Chat general", "Chat général", "Genel sohbet", "Жалпы чат", "Czat ogólny", "Chat geral"],
  ["chat.tableChat", "Чат стола", "Table chat", "Чат столу", "Tisch-Chat", "Chat de la mesa", "Chat de la table", "Masa sohbeti", "Үстел чаты", "Czat stołu", "Chat da mesa"],
  ["status.online", "В сети", "Online", "В мережі", "Online", "En línea", "En ligne", "Çevrimiçi", "Желіде", "Online", "Online"],
  ["status.table", "За игровым столом", "At a game table", "За ігровим столом", "Am Spieltisch", "En una mesa de juego", "À une table de jeu", "Oyun masasında", "Ойын үстелінде", "Przy stole gry", "Em uma mesa de jogo"],
  ["status.tournament", "В турнире", "In a tournament", "У турнірі", "Im Turnier", "En un torneo", "En tournoi", "Turnuvada", "Турнирде", "W turnieju", "Em um torneio"],
  ["status.dnd", "Не беспокоить", "Do not disturb", "Не турбувати", "Nicht stören", "No molestar", "Ne pas déranger", "Rahatsız etme", "Мазаламау", "Nie przeszkadzać", "Não perturbe"],
  ["status.offline", "Не в сети", "Offline", "Не в мережі", "Offline", "Sin conexión", "Hors ligne", "Çevrimdışı", "Желіде емес", "Offline", "Offline"],

  // ---- Rooms ----
  ["room.create", "Создать комнату", "Create room", "Створити кімнату", "Raum erstellen", "Crear sala", "Créer une salle", "Oda oluştur", "Бөлме жасау", "Utwórz pokój", "Criar sala"],
  ["room.name", "Название комнаты", "Room name", "Назва кімнати", "Raumname", "Nombre de la sala", "Nom de la salle", "Oda adı", "Бөлме атауы", "Nazwa pokoju", "Nome da sala"],
  ["room.private", "Приватная комната", "Private room", "Приватна кімната", "Privater Raum", "Sala privada", "Salle privée", "Özel oda", "Жеке бөлме", "Prywatny pokój", "Sala privada"],
  ["room.public", "Публичный стол", "Public table", "Публічний стіл", "Öffentlicher Tisch", "Mesa pública", "Table publique", "Herkese açık masa", "Жалпы үстел", "Publiczny stół", "Mesa pública"],
  ["room.password", "Пароль", "Password", "Пароль", "Passwort", "Contraseña", "Mot de passe", "Şifre", "Құпиясөз", "Hasło", "Senha"],
  ["room.quickPlay", "Быстрая онлайн-игра", "Quick online game", "Швидка онлайн-гра", "Schnelles Online-Spiel", "Partida rápida en línea", "Partie rapide en ligne", "Hızlı çevrimiçi oyun", "Жылдам онлайн ойын", "Szybka gra online", "Jogo online rápido"],
  ["room.withBots", "Игра с ботами", "Play with bots", "Гра з ботами", "Mit Bots spielen", "Jugar con bots", "Jouer avec des bots", "Botlarla oyna", "Боттармен ойнау", "Graj z botami", "Jogar com bots"],
  ["room.freeSeats", "Свободных мест: {count}", "Free seats: {count}", "Вільних місць: {count}", "Freie Plätze: {count}", "Asientos libres: {count}", "Places libres : {count}", "Boş koltuk: {count}", "Бос орындар: {count}", "Wolnych miejsc: {count}", "Lugares livres: {count}"],

  // ---- Halls ----
  ["hall.bronze", "Bronze", "Bronze", "Bronze", "Bronze", "Bronze", "Bronze", "Bronze", "Bronze", "Bronze", "Bronze"],
  ["hall.silver", "Silver", "Silver", "Silver", "Silver", "Silver", "Silver", "Silver", "Silver", "Silver", "Silver"],
  ["hall.gold", "Gold", "Gold", "Gold", "Gold", "Gold", "Gold", "Gold", "Gold", "Gold", "Gold"],
  ["hall.blackRoom", "Black Room", "Black Room", "Black Room", "Black Room", "Black Room", "Black Room", "Black Room", "Black Room", "Black Room", "Black Room"],
  ["hall.title", "Игровой зал", "Game hall", "Ігровий зал", "Spielsaal", "Sala de juego", "Salle de jeu", "Oyun salonu", "Ойын залы", "Sala gier", "Salão de jogos"],
  ["hall.minBet", "Минимальная ставка", "Minimum bet", "Мінімальна ставка", "Mindesteinsatz", "Apuesta mínima", "Mise minimale", "Minimum bahis", "Ең төмен тігім", "Minimalny zakład", "Aposta mínima"],
  ["hall.maxBet", "Максимальная ставка", "Maximum bet", "Максимальна ставка", "Maximaleinsatz", "Apuesta máxima", "Mise maximale", "Maksimum bahis", "Ең жоғары тігім", "Maksymalny zakład", "Aposta máxima"],
  ["hall.unlockLevel", "Доступно с уровня {level}", "Unlocks at level {level}", "Доступно з рівня {level}", "Verfügbar ab Level {level}", "Disponible desde el nivel {level}", "Disponible dès le niveau {level}", "Seviye {level} ile açılır", "{level} деңгейден қолжетімді", "Dostępne od poziomu {level}", "Disponível a partir do nível {level}"],

  // ---- Fortune wheel ----
  ["wheel.fortuneWheel", "Колесо фортуны", "Fortune Wheel", "Колесо фортуни", "Glücksrad", "Rueda de la fortuna", "Roue de la fortune", "Şans çarkı", "Бақыт дөңгелегі", "Koło fortuny", "Roda da fortuna"],
  ["wheel.freeSpin", "Бесплатное вращение", "Free spin", "Безкоштовне обертання", "Gratisdrehung", "Giro gratis", "Rotation gratuite", "Ücretsiz çevirme", "Тегін айналдыру", "Darmowy obrót", "Giro grátis"],
  ["wheel.nextSpinIn", "До следующего вращения: {time}", "Next spin in: {time}", "До наступного обертання: {time}", "Nächste Drehung in: {time}", "Próximo giro en: {time}", "Prochaine rotation dans : {time}", "Sonraki çevirmeye: {time}", "Келесі айналдыруға: {time}", "Następny obrót za: {time}", "Próximo giro em: {time}"],
  ["wheel.spinNow", "Крутить колесо", "Spin the wheel", "Крутити колесо", "Rad drehen", "Girar la rueda", "Tourner la roue", "Çarkı çevir", "Дөңгелекті айналдыру", "Zakręć kołem", "Girar a roda"],
  ["wheel.activeTime", "Активная игра сегодня: {time}", "Active play today: {time}", "Активна гра сьогодні: {time}", "Aktive Spielzeit heute: {time}", "Juego activo hoy: {time}", "Jeu actif aujourd'hui : {time}", "Bugün aktif oyun: {time}", "Бүгінгі белсенді ойын: {time}", "Aktywna gra dziś: {time}", "Jogo ativo hoje: {time}"],
  ["wheel.lastRewards", "Последние награды", "Recent rewards", "Останні нагороди", "Letzte Belohnungen", "Recompensas recientes", "Récompenses récentes", "Son ödüller", "Соңғы марапаттар", "Ostatnie nagrody", "Recompensas recentes"],
  ["wheel.youWon", "Вы выиграли: {reward}", "You won: {reward}", "Ви виграли: {reward}", "Du hast gewonnen: {reward}", "Has ganado: {reward}", "Vous avez gagné : {reward}", "Kazandın: {reward}", "Сіз ұттыңыз: {reward}", "Wygrałeś: {reward}", "Você ganhou: {reward}"],

  // ---- Responsible play ----
  ["responsible.disclaimer", "Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+", "Virtual chips have no monetary value and cannot be cashed out. 18+", "Віртуальні фішки, не мають грошової цінності, виведення неможливе. 18+", "Virtuelle Chips haben keinen Geldwert und können nicht ausgezahlt werden. 18+", "Las fichas virtuales no tienen valor monetario y no se pueden retirar. 18+", "Les jetons virtuels n'ont aucune valeur monétaire et ne peuvent pas être retirés. 18+", "Sanal fişlerin parasal değeri yoktur ve çekilemez. 18+", "Виртуалды фишкалардың ақшалай құны жоқ, шығару мүмкін емес. 18+", "Wirtualne żetony nie mają wartości pieniężnej i nie można ich wypłacić. 18+", "Fichas virtuais não têm valor monetário e não podem ser sacadas. 18+"],
  ["responsible.breakReminder", "Вы играете уже 45 минут. Рекомендуем немного отдохнуть и размяться.", "You have been playing for 45 minutes. We recommend taking a short break and stretching.", "Ви граєте вже 45 хвилин. Рекомендуємо трохи відпочити та розім'ятися.", "Du spielst seit 45 Minuten. Wir empfehlen eine kurze Pause und etwas Bewegung.", "Llevas 45 minutos jugando. Te recomendamos descansar un poco y estirarte.", "Vous jouez depuis 45 minutes. Nous vous recommandons de faire une pause et de vous étirer.", "45 dakikadır oynuyorsun. Kısa bir mola verip esnemenizi öneririz.", "Сіз 45 минут ойнап жатырсыз. Аздап демалып, созылуды ұсынамыз.", "Grasz już 45 minut. Zalecamy krótką przerwę i rozprostowanie kości.", "Você está jogando há 45 minutos. Recomendamos descansar um pouco e se alongar."],
  ["responsible.continue", "Продолжить", "Continue", "Продовжити", "Weiter", "Continuar", "Continuer", "Devam et", "Жалғастыру", "Kontynuuj", "Continuar"],
  ["responsible.mainMenu", "Вернуться в главное меню", "Back to main menu", "Повернутися до головного меню", "Zurück zum Hauptmenü", "Volver al menú principal", "Retour au menu principal", "Ana menüye dön", "Басты мәзірге оралу", "Wróć do menu głównego", "Voltar ao menu principal"],
  ["responsible.dailyLossLimit", "Дневной лимит проигрыша", "Daily loss limit", "Денний ліміт програшу", "Tägliches Verlustlimit", "Límite diario de pérdidas", "Limite de perte quotidienne", "Günlük kayıp limiti", "Күнделікті ұтылыс шегі", "Dzienny limit przegranej", "Limite diário de perdas"],

  // ---- Shop ----
  ["shop.buy", "Купить", "Buy", "Купити", "Kaufen", "Comprar", "Acheter", "Satın al", "Сатып алу", "Kup", "Comprar"],
  ["shop.equip", "Надеть", "Equip", "Вдягнути", "Anziehen", "Equipar", "Équiper", "Kuşan", "Кию", "Załóż", "Equipar"],
  ["shop.equipped", "Надето", "Equipped", "Вдягнуто", "Angezogen", "Equipado", "Équipé", "Kuşanıldı", "Киілген", "Założone", "Equipado"],
  ["shop.owned", "В наличии", "Owned", "В наявності", "Im Besitz", "En propiedad", "Possédé", "Sahipsin", "Бар", "Posiadane", "Adquirido"],
  ["shop.tryOn", "Примерка", "Try on", "Примірка", "Anprobieren", "Probar", "Essayer", "Dene", "Киіп көру", "Przymierz", "Experimentar"],
  ["shop.price", "Цена", "Price", "Ціна", "Preis", "Precio", "Prix", "Fiyat", "Баға", "Cena", "Preço"],
  ["shop.requiredLevel", "Требуется уровень {level}", "Requires level {level}", "Потрібен рівень {level}", "Erfordert Level {level}", "Requiere nivel {level}", "Niveau {level} requis", "Seviye {level} gerekli", "{level} деңгей қажет", "Wymaga poziomu {level}", "Requer nível {level}"],
  ["shop.category", "Категория", "Category", "Категорія", "Kategorie", "Categoría", "Catégorie", "Kategori", "Санат", "Kategoria", "Categoria"],
  ["shop.currency", "Валюта", "Currency", "Валюта", "Währung", "Moneda", "Devise", "Para birimi", "Валюта", "Waluta", "Moeda"],
  ["shop.available", "Доступные", "Available", "Доступні", "Verfügbar", "Disponibles", "Disponibles", "Mevcut", "Қолжетімді", "Dostępne", "Disponíveis"],
  ["shop.purchased", "Приобретённые", "Purchased", "Придбані", "Gekauft", "Comprados", "Achetés", "Satın alınanlar", "Сатып алынғандар", "Kupione", "Comprados"],
  ["shop.rarityCommon", "Обычный", "Common", "Звичайний", "Gewöhnlich", "Común", "Commun", "Sıradan", "Қарапайым", "Zwykły", "Comum"],
  ["shop.rarityUncommon", "Необычный", "Uncommon", "Незвичайний", "Ungewöhnlich", "Poco común", "Peu commun", "Nadir olmayan", "Ерекше", "Niezwykły", "Incomum"],
  ["shop.rarityRare", "Редкий", "Rare", "Рідкісний", "Selten", "Raro", "Rare", "Nadir", "Сирек", "Rzadki", "Raro"],
  ["shop.rarityEpic", "Эпический", "Epic", "Епічний", "Episch", "Épico", "Épique", "Epik", "Эпикалық", "Epicki", "Épico"],
  ["shop.rarityLegendary", "Легендарный", "Legendary", "Легендарний", "Legendär", "Legendario", "Légendaire", "Efsanevi", "Аңызға айналған", "Legendarny", "Lendário"],
  ["shop.rarityMythic", "Мифический", "Mythic", "Міфічний", "Mythisch", "Mítico", "Mythique", "Mitik", "Мифтік", "Mityczny", "Mítico"],
  ["shop.sortCheap", "Сначала дешёвые", "Cheapest first", "Спочатку дешеві", "Günstigste zuerst", "Más baratos primero", "Moins chers d'abord", "Önce ucuzlar", "Алдымен арзандар", "Najpierw najtańsze", "Mais baratos primeiro"],
  ["shop.sortExpensive", "Сначала дорогие", "Most expensive first", "Спочатку дорогі", "Teuerste zuerst", "Más caros primero", "Plus chers d'abord", "Önce pahalılar", "Алдымен қымбаттар", "Najpierw najdroższe", "Mais caros primeiro"],
  ["shop.sortRarity", "По редкости", "By rarity", "За рідкістю", "Nach Seltenheit", "Por rareza", "Par rareté", "Nadirliğe göre", "Сиректігі бойынша", "Według rzadkości", "Por raridade"],
  ["shop.sortLevel", "По уровню", "By level", "За рівнем", "Nach Level", "Por nivel", "Par niveau", "Seviyeye göre", "Деңгей бойынша", "Według poziomu", "Por nível"],
  ["shop.sortNew", "Сначала новые", "Newest first", "Спочатку нові", "Neueste zuerst", "Novedades primero", "Nouveautés d'abord", "Önce yeniler", "Алдымен жаңалар", "Najpierw najnowsze", "Novidades primeiro"],
  ["shop.sortAvailable", "Сначала доступные", "Available first", "Спочатку доступні", "Verfügbare zuerst", "Disponibles primero", "Disponibles d'abord", "Önce mevcutlar", "Алдымен қолжетімділер", "Najpierw dostępne", "Disponíveis primeiro"],
  ["shop.sortName", "По названию", "By name", "За назвою", "Nach Name", "Por nombre", "Par nom", "İsme göre", "Атауы бойынша", "Według nazwy", "Por nome"],

  // ---- Quests, achievements, levels ----
  ["quests.daily", "Ежедневные", "Daily", "Щоденні", "Täglich", "Diarias", "Quotidiennes", "Günlük", "Күнделікті", "Dzienne", "Diárias"],
  ["quests.weekly", "Еженедельные", "Weekly", "Щотижневі", "Wöchentlich", "Semanales", "Hebdomadaires", "Haftalık", "Апталық", "Tygodniowe", "Semanais"],
  ["quests.achievements", "Достижения", "Achievements", "Досягнення", "Erfolge", "Logros", "Succès", "Başarımlar", "Жетістіктер", "Osiągnięcia", "Conquistas"],
  ["quests.claim", "Забрать", "Claim", "Забрати", "Abholen", "Reclamar", "Récupérer", "Al", "Алу", "Odbierz", "Resgatar"],
  ["quests.claimAll", "Забрать все", "Claim all", "Забрати всі", "Alle abholen", "Reclamar todo", "Tout récupérer", "Hepsini al", "Барлығын алу", "Odbierz wszystko", "Resgatar tudo"],
  ["quests.claimed", "Получено", "Claimed", "Отримано", "Abgeholt", "Reclamado", "Récupéré", "Alındı", "Алынды", "Odebrane", "Resgatado"],
  ["quests.locked", "Заблокировано", "Locked", "Заблоковано", "Gesperrt", "Bloqueado", "Verrouillé", "Kilitli", "Бұғатталған", "Zablokowane", "Bloqueado"],
  ["quests.reward", "Награда", "Reward", "Нагорода", "Belohnung", "Recompensa", "Récompense", "Ödül", "Марапат", "Nagroda", "Recompensa"],
  ["quests.progress", "Прогресс: {current}/{target}", "Progress: {current}/{target}", "Прогрес: {current}/{target}", "Fortschritt: {current}/{target}", "Progreso: {current}/{target}", "Progression : {current}/{target}", "İlerleme: {current}/{target}", "Прогресс: {current}/{target}", "Postęp: {current}/{target}", "Progresso: {current}/{target}"],
  ["quests.completed", "Выполнено", "Completed", "Виконано", "Abgeschlossen", "Completado", "Terminé", "Tamamlandı", "Орындалды", "Ukończone", "Concluído"],
  ["quests.levelUp", "Новый уровень: {level}!", "Level up: {level}!", "Новий рівень: {level}!", "Levelaufstieg: {level}!", "¡Nuevo nivel: {level}!", "Niveau supérieur : {level} !", "Seviye atladın: {level}!", "Жаңа деңгей: {level}!", "Nowy poziom: {level}!", "Novo nível: {level}!"],
  ["quests.nextLevel", "До следующего уровня: {xp} XP", "{xp} XP to next level", "До наступного рівня: {xp} XP", "Noch {xp} XP bis zum nächsten Level", "{xp} XP para el siguiente nivel", "{xp} XP avant le niveau suivant", "Sonraki seviyeye {xp} XP", "Келесі деңгейге {xp} XP", "{xp} XP do następnego poziomu", "{xp} XP para o próximo nível"],

  // ---- Errors ----
  ["error.insufficientFunds", "Недостаточно фишек", "Insufficient chips", "Недостатньо фішок", "Nicht genügend Chips", "Fichas insuficientes", "Jetons insuffisants", "Yetersiz fiş", "Фишка жеткіліксіз", "Za mało żetonów", "Fichas insuficientes"],
  ["error.betTooSmall", "Ставка слишком мала", "Bet is too small", "Ставка занадто мала", "Einsatz ist zu klein", "La apuesta es demasiado pequeña", "La mise est trop petite", "Bahis çok küçük", "Тігім тым аз", "Zakład jest za mały", "Aposta muito pequena"],
  ["error.betTooBig", "Ставка слишком велика", "Bet is too large", "Ставка занадто велика", "Einsatz ist zu groß", "La apuesta es demasiado grande", "La mise est trop grande", "Bahis çok büyük", "Тігім тым көп", "Zakład jest za duży", "Aposta muito grande"],
  ["error.nicknameTaken", "Этот никнейм уже занят", "This nickname is already taken", "Цей нікнейм уже зайнятий", "Dieser Spielername ist bereits vergeben", "Este apodo ya está en uso", "Ce pseudo est déjà pris", "Bu oyuncu adı zaten kullanılıyor", "Бұл лақап ат бос емес", "Ta nazwa jest już zajęta", "Este apelido já está em uso"],
  ["error.invalidNickname", "Недопустимый никнейм", "Invalid nickname", "Неприпустимий нікнейм", "Ungültiger Spielername", "Apodo no válido", "Pseudo invalide", "Geçersiz oyuncu adı", "Жарамсыз лақап ат", "Nieprawidłowa nazwa", "Apelido inválido"],
  ["error.connectionLost", "Соединение потеряно. Переподключение…", "Connection lost. Reconnecting…", "З'єднання втрачено. Перепідключення…", "Verbindung verloren. Neuverbindung…", "Conexión perdida. Reconectando…", "Connexion perdue. Reconnexion…", "Bağlantı koptu. Yeniden bağlanılıyor…", "Байланыс үзілді. Қайта қосылуда…", "Utracono połączenie. Ponowne łączenie…", "Conexão perdida. Reconectando…"],
  ["error.somethingWrong", "Что-то пошло не так. Попробуйте ещё раз.", "Something went wrong. Please try again.", "Щось пішло не так. Спробуйте ще раз.", "Etwas ist schiefgelaufen. Bitte versuche es erneut.", "Algo salió mal. Inténtalo de nuevo.", "Quelque chose s'est mal passé. Veuillez réessayer.", "Bir şeyler ters gitti. Lütfen tekrar dene.", "Бір нәрсе дұрыс болмады. Қайта көріңіз.", "Coś poszło nie tak. Spróbuj ponownie.", "Algo deu errado. Tente novamente."],
  ["error.roomFull", "В комнате нет свободных мест", "The room is full", "У кімнаті немає вільних місць", "Der Raum ist voll", "La sala está llena", "La salle est pleine", "Oda dolu", "Бөлме толық", "Pokój jest pełny", "A sala está cheia"],
  ["error.wrongPassword", "Неверный пароль", "Wrong password", "Невірний пароль", "Falsches Passwort", "Contraseña incorrecta", "Mot de passe incorrect", "Yanlış şifre", "Қате құпиясөз", "Błędne hasło", "Senha incorreta"],

  // ---- Game actions ----
  ["action.higher", "Выше", "Higher", "Вище", "Höher", "Mayor", "Plus haut", "Yüksek", "Жоғары", "Wyżej", "Maior"],
  ["action.lower", "Ниже", "Lower", "Нижче", "Niedriger", "Menor", "Plus bas", "Düşük", "Төмен", "Niżej", "Menor"],
  ["action.currentCard", "Текущая карта", "Current card", "Поточна карта", "Aktuelle Karte", "Carta actual", "Carte actuelle", "Mevcut kart", "Ағымдағы карта", "Bieżąca karta", "Carta atual"],
  ["action.streak", "Серия: {count}", "Streak: {count}", "Серія: {count}", "Serie: {count}", "Racha: {count}", "Série : {count}", "Seri: {count}", "Серия: {count}", "Seria: {count}", "Sequência: {count}"],
  ["action.chooseNumbers", "Выберите числа", "Choose your numbers", "Оберіть числа", "Wähle deine Zahlen", "Elige tus números", "Choisissez vos numéros", "Sayılarını seç", "Сандарды таңдаңыз", "Wybierz liczby", "Escolha seus números"],
  ["action.quickPick", "Случайный выбор", "Quick pick", "Випадковий вибір", "Zufallsauswahl", "Selección aleatoria", "Choix aléatoire", "Rastgele seçim", "Кездейсоқ таңдау", "Losowy wybór", "Escolha aleatória"],
  ["action.draw", "Розыгрыш", "Draw", "Розіграш", "Ziehung", "Sorteo", "Tirage", "Çekiliş", "Ұтыс ойыны", "Losowanie", "Sorteio"],
  ["action.autospin", "Автоспин", "Autospin", "Автоспін", "Autospin", "Giro automático", "Rotation auto", "Otomatik çevirme", "Автоспин", "Autospin", "Giro automático"],
  ["action.leverHint", "Потяните рычаг вниз", "Pull the lever down", "Потягніть важіль вниз", "Ziehe den Hebel nach unten", "Tira de la palanca hacia abajo", "Tirez le levier vers le bas", "Kolu aşağı çek", "Тұтқаны төмен тартыңыз", "Pociągnij dźwignię w dół", "Puxe a alavanca para baixo"],
  ["action.balls", "Шарики", "Balls", "Кульки", "Kugeln", "Bolas", "Billes", "Toplar", "Шарлар", "Kulki", "Bolinhas"],
  ["action.ballCount", "Количество шариков: {count}", "Number of balls: {count}", "Кількість кульок: {count}", "Anzahl der Kugeln: {count}", "Número de bolas: {count}", "Nombre de billes : {count}", "Top sayısı: {count}", "Шарлар саны: {count}", "Liczba kulek: {count}", "Número de bolinhas: {count}"],
  ["action.totalCost", "Общая стоимость: {amount}", "Total cost: {amount}", "Загальна вартість: {amount}", "Gesamtkosten: {amount}", "Coste total: {amount}", "Coût total : {amount}", "Toplam maliyet: {amount}", "Жалпы құны: {amount}", "Łączny koszt: {amount}", "Custo total: {amount}"],
  ["action.tickets", "Билеты", "Tickets", "Квитки", "Lose", "Boletos", "Tickets", "Biletler", "Билеттер", "Bilety", "Bilhetes"],
  ["action.scratchHint", "Сотрите покрытие всего билета", "Scratch the whole ticket coating", "Зітріть покриття всього квитка", "Rubbele die ganze Losbeschichtung frei", "Rasca todo el recubrimiento del boleto", "Grattez tout le revêtement du ticket", "Biletin tüm kaplamasını kazı", "Билеттің барлық жабынын өшіріңіз", "Zetrzyj całą powłokę losu", "Raspe todo o revestimento do bilhete"],
  ["action.freeSpins", "Фриспины: {count}", "Free spins: {count}", "Фріспіни: {count}", "Freispiele: {count}", "Giros gratis: {count}", "Rotations gratuites : {count}", "Ücretsiz çevirme: {count}", "Тегін айналдыру: {count}", "Darmowe obroty: {count}", "Giros grátis: {count}"],
  ["action.paytable", "Таблица выплат", "Paytable", "Таблиця виплат", "Auszahlungstabelle", "Tabla de pagos", "Table des gains", "Ödeme tablosu", "Төлем кестесі", "Tabela wypłat", "Tabela de pagamentos"],
  ["action.riskLow", "Низкий риск", "Low risk", "Низький ризик", "Niedriges Risiko", "Riesgo bajo", "Risque faible", "Düşük risk", "Төмен тәуекел", "Niskie ryzyko", "Risco baixo"],
  ["action.riskMedium", "Средний риск", "Medium risk", "Середній ризик", "Mittleres Risiko", "Riesgo medio", "Risque moyen", "Orta risk", "Орташа тәуекел", "Średnie ryzyko", "Risco médio"],
  ["action.riskHigh", "Высокий риск", "High risk", "Високий ризик", "Hohes Risiko", "Riesgo alto", "Risque élevé", "Yüksek risk", "Жоғары тәуекел", "Wysokie ryzyko", "Risco alto"],

  // ---- Profile & leaderboards ----
  ["profile.leaderboard", "Таблица лидеров", "Leaderboard", "Таблиця лідерів", "Rangliste", "Clasificación", "Classement", "Liderlik tablosu", "Көшбасшылар кестесі", "Ranking", "Ranking"],
  ["profile.wins", "Победы", "Wins", "Перемоги", "Siege", "Victorias", "Victoires", "Galibiyetler", "Жеңістер", "Wygrane", "Vitórias"],
  ["profile.losses", "Поражения", "Losses", "Поразки", "Niederlagen", "Derrotas", "Défaites", "Mağlubiyetler", "Жеңілістер", "Porażki", "Derrotas"],
  ["profile.winRate", "Процент побед", "Win rate", "Відсоток перемог", "Siegquote", "Porcentaje de victorias", "Taux de victoire", "Kazanma oranı", "Жеңіс пайызы", "Procent wygranych", "Taxa de vitórias"],
  ["profile.biggestWin", "Крупнейший выигрыш", "Biggest win", "Найбільший виграш", "Größter Gewinn", "Mayor ganancia", "Plus gros gain", "En büyük kazanç", "Ең үлкен ұтыс", "Największa wygrana", "Maior ganho"],
  ["profile.maxMultiplier", "Рекордный множитель", "Record multiplier", "Рекордний множник", "Rekord-Multiplikator", "Multiplicador récord", "Multiplicateur record", "Rekor çarpan", "Рекордтық көбейткіш", "Rekordowy mnożnik", "Multiplicador recorde"],
  ["profile.registered", "Дата регистрации", "Registration date", "Дата реєстрації", "Registrierungsdatum", "Fecha de registro", "Date d'inscription", "Kayıt tarihi", "Тіркелу күні", "Data rejestracji", "Data de registro"],
  ["profile.title", "Титул", "Title", "Титул", "Titel", "Título", "Titre", "Unvan", "Атақ", "Tytuł", "Título"],
  ["profile.favoriteGame", "Любимая игра", "Favorite game", "Улюблена гра", "Lieblingsspiel", "Juego favorito", "Jeu préféré", "Favori oyun", "Сүйікті ойын", "Ulubiona gra", "Jogo favorito"],
  ["profile.shareCard", "Поделиться визиткой", "Share player card", "Поділитися візиткою", "Spielerkarte teilen", "Compartir tarjeta de jugador", "Partager la carte du joueur", "Oyuncu kartını paylaş", "Ойыншы визиткасын бөлісу", "Udostępnij wizytówkę gracza", "Compartilhar cartão do jogador"],
  ["profile.savePng", "Сохранить в PNG", "Save as PNG", "Зберегти у PNG", "Als PNG speichern", "Guardar como PNG", "Enregistrer en PNG", "PNG olarak kaydet", "PNG ретінде сақтау", "Zapisz jako PNG", "Salvar como PNG"],
  ["profile.feed", "Лента событий", "Activity feed", "Стрічка подій", "Aktivitäts-Feed", "Actividad de amigos", "Fil d'activité", "Etkinlik akışı", "Оқиғалар лентасы", "Kanał aktywności", "Feed de atividades"],

  // ---- Tournaments ----
  ["tournament.entryFee", "Вход: {amount} фишек", "Entry: {amount} chips", "Вхід: {amount} фішок", "Eintritt: {amount} Chips", "Entrada: {amount} fichas", "Entrée : {amount} jetons", "Giriş: {amount} fiş", "Кіру: {amount} фишка", "Wstęp: {amount} żetonów", "Entrada: {amount} fichas"],
  ["tournament.prizePool", "Призовой фонд", "Prize pool", "Призовий фонд", "Preispool", "Fondo de premios", "Cagnotte", "Ödül havuzu", "Жүлде қоры", "Pula nagród", "Premiação total"],
  ["tournament.participants", "Участники", "Participants", "Учасники", "Teilnehmer", "Participantes", "Participants", "Katılımcılar", "Қатысушылар", "Uczestnicy", "Participantes"],
  ["tournament.startsIn", "Начало через {time}", "Starts in {time}", "Початок через {time}", "Beginnt in {time}", "Comienza en {time}", "Commence dans {time}", "{time} içinde başlıyor", "{time} кейін басталады", "Start za {time}", "Começa em {time}"],
  ["tournament.champion", "Чемпион", "Champion", "Чемпіон", "Champion", "Campeón", "Champion", "Şampiyon", "Чемпион", "Mistrz", "Campeão"],
  ["tournament.tournamentChips", "Турнирные фишки", "Tournament chips", "Турнірні фішки", "Turnierchips", "Fichas de torneo", "Jetons de tournoi", "Turnuva fişleri", "Турнир фишкалары", "Żetony turniejowe", "Fichas de torneio"],

  // ---- Settings ----
  ["settings.language", "Язык", "Language", "Мова", "Sprache", "Idioma", "Langue", "Dil", "Тіл", "Język", "Idioma"],
  ["settings.music", "Музыка", "Music", "Музика", "Musik", "Música", "Musique", "Müzik", "Музыка", "Muzyka", "Música"],
  ["settings.soundEffects", "Звуковые эффекты", "Sound effects", "Звукові ефекти", "Soundeffekte", "Efectos de sonido", "Effets sonores", "Ses efektleri", "Дыбыс эффектілері", "Efekty dźwiękowe", "Efeitos sonoros"],
  ["settings.interfaceSounds", "Звуки интерфейса", "Interface sounds", "Звуки інтерфейсу", "Oberflächenklänge", "Sonidos de la interfaz", "Sons de l'interface", "Arayüz sesleri", "Интерфейс дыбыстары", "Dźwięki interfejsu", "Sons da interface"],
  ["settings.mute", "Без звука", "Mute", "Без звуку", "Stumm", "Silencio", "Muet", "Sessiz", "Дыбыссыз", "Wycisz", "Silenciar"],
  ["settings.chatEnabled", "Чат включён", "Chat enabled", "Чат увімкнено", "Chat aktiviert", "Chat activado", "Chat activé", "Sohbet açık", "Чат қосулы", "Czat włączony", "Chat ativado"],
  ["settings.notifications", "Уведомления", "Notifications", "Сповіщення", "Benachrichtigungen", "Notificaciones", "Notifications", "Bildirimler", "Хабарламалар", "Powiadomienia", "Notificações"],
  ["settings.privacy", "Приватность", "Privacy", "Приватність", "Privatsphäre", "Privacidad", "Confidentialité", "Gizlilik", "Құпиялылық", "Prywatność", "Privacidade"],
  ["settings.hideStatus", "Скрыть статус", "Hide status", "Приховати статус", "Status verbergen", "Ocultar estado", "Masquer le statut", "Durumu gizle", "Мәртебені жасыру", "Ukryj status", "Ocultar status"],
  ["settings.testSound", "Прослушать звук", "Test sound", "Прослухати звук", "Sound testen", "Probar sonido", "Tester le son", "Sesi test et", "Дыбысты тыңдау", "Przetestuj dźwięk", "Testar som"],
];

export const DICT: Record<Lang, Record<string, string>> = Object.fromEntries(
  LANGS.map((lang, i) => [
    lang.code,
    Object.fromEntries(ENTRIES.map((entry) => [entry[0], entry[i + 1]])),
  ]),
) as Record<Lang, Record<string, string>>;

/**
 * Translate `key` into `lang`, substituting {name} placeholders from params.
 * Fallback chain: lang -> en -> ru -> the key itself.
 */
export function t(
  lang: Lang,
  key: string,
  params?: Record<string, string | number>,
): string {
  const template = DICT[lang]?.[key] ?? DICT.en[key] ?? DICT.ru[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
