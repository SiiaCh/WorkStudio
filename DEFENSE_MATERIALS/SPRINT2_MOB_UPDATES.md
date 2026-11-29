# SPRINT2_MOB_UPDATES — оновлення MOB після рев'ю СРС і Sprint #2 demo

Дата: 29.11.2026. База: `origin/main` `5e90682` (підтягнуто `git pull --ff-only`; збігається з архівом
`WorkStudio-main (3).zip`). Нові коміти команди MOB не зачіпають; важливе для MOB: бекенд тепер повертає
`INTERVAL_IN_PAST`, якщо **початок** інтервалу вже минув (раніше — кінець). Застосунок і так блокує такий вибір
(`BookingValidation`: «Choose a future date and time»).

## MOB-задачі зі скриншоту Sprint Backlog

| Задача | Що зроблено | Файли |
|---|---|---|
| Recurring booking configuration screen + integration with the backend | Новий екран «Weekly booking»: робоче місце, тариф, перша/остання дата, дні тижня, час → `POST /bookings/recurring/preview` (нічого не резервує) → для кожної зайнятої дати вибір вільного іншого місця → `POST /bookings/recurring` (`confirm: true`, вся серія атомарно). 409 `RECURRING_CONFLICT` → нічого не створено, автоматична повторна перевірка | `RecurringScreen.kt`, `RecurringLogic.kt`, `WorkApi.kt`, `Models.kt` |
| Booking history and current bookings screen | Історія: фільтри статусу (All / Awaiting payment / Confirmed / Completed / Cancelled) і періоду (All time / Upcoming / Last 30 days / Last 3 months) — на сервері (`status`, `fromDate`, `toDate`); пошук за місцем / тарифом / ID; лічильник «N booking(s) found»; Retry при помилці; позначка «Part of a weekly series · paid separately». Поточні — у Календарі (Day/Week/Month) | `AccountScreens.kt`, `Formatters.kt` |
| More time offers when chosen workspace is booked for chosen hours | Картка зайнятого місця показує до 3 вільних слотів **тієї ж тривалості** (найближчий пізніший і ранніший); тап підставляє From/To. Те саме — на екрані деталей над списком вільних діапазонів. Слоти вантажаться один раз на зміну дати/часу, не в 1-секундному опитуванні | `alternativeTimes()` у `RecurringLogic.kt`, `SpacesScreens.kt` |
| Correct information / duplicated screens; design corrections | Однакові назви полів скрізь: «Location», «Description» (було «Zone», «Features» на деталях); кнопка зайнятого місця «See all free time»; спільний `showDatePicker` замість дубльованого коду; екран Weekly booking у тому ж стилі (кольори, кнопки, бейджі) | `SpacesScreens.kt`, `RecurringScreen.kt` |
| Available workspaces / availability integration | Вже було, перевірено сумісність із новим бекендом | — |

## Що з рев'ю СРС (18.11) стосується MOB

Рев'ю — про документ СРС (узгодженість UC/FR), а не про код. Для MOB застосовні:

- **R01 / UC4** — кожна дата серії — окреме бронювання «Awaiting payment», оплачується окремо; оплачена дата
  лишається Confirmed, навіть якщо інша прострочена. Так і реалізовано: серія створюється атомарно, оплата —
  по кожній картці в My bookings. Екран прямо пише це клієнту.
- **UC4: перша дата і явний вибір по кожній даті** — є поле «First date» і вибір альтернативи для кожної
  зайнятої дати окремо.
- **UC3: порожній стан без передумови «є бронювання»** — «No upcoming bookings found» + «Book a workspace»;
  в історії — «You have no bookings yet» / «No bookings match the filters».
- **UC5: фільтрація історії й перехід до деталей** — реалізовано (фільтри + тап → деталі).

Решта (R02–R10: видалення робочих місць, тарифи в БД, адмін-сценарії, аналітика, recovery, change control) — BE/WEB/Doc.

## Перевірка

- `gradlew :app:testDebugUnitTest :app:assembleDebug` — **25 юніт-тестів, усі зелені**, APK зібрано.
  Новий `RecurringLogicTest` (7): дати серії, валідація, невирішені конфлікти, пропозиції часу, фільтри історії.
- API-контракт перевірено на сервері Render тестовими акаунтами A/B:
  preview (3 дати, `canCreate: true`, ₴300) → create (серія з 3 бронювань, `isRecurring: true`);
  для клієнта B ті ж дати → `BOOKING_CONFLICT` з альтернативами Desk A2/A3/Test Desk, create → `409 RECURRING_CONFLICT`;
  історія з `status=PENDING_PAYMENT`, `fromDate`, `fromDate+toDate` фільтрує правильно.
- **BLOCKED: перевірка UI на емуляторі.** 29.11 емулятор не запускається: «x86_64 emulation currently requires
  hardware acceleration» — у Windows вимкнено гіпервізор (HyperVisorPresent: False). Потрібно ввімкнути
  «Windows Hypervisor Platform» (Компоненти Windows) і перезавантажити ПК, після цього — пройти сценарій нижче.

## Сценарій для демонстрації

1. Spaces → «↻ Weekly booking» (або деталі місця → «Book weekly»).
2. Desk A1, Standard, перша дата завтра, остання +4 тижні, день тижня, 10:00–11:00 → «Check availability».
3. Якщо дата зайнята — вибрати «Free instead: Desk A2» → «Confirm N bookings».
4. Booking → History → фільтр «Awaiting payment» → картки з «Part of a weekly series», кожну оплатити окремо.
5. Spaces: вибрати час, коли місце зайняте → на картці «Free for the same duration: 09:00–10:00 …» → тап.
