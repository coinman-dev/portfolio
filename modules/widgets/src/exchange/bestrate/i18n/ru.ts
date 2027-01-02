/** English source text -> Russian for the Best Rate tab. */
export const RU: Record<string, string> = {
  // ---------- form ----------
  'Switch language': 'Сменить язык',
  'Could not load networks: {error}': 'Не удалось загрузить сети: {error}',
  'LI.FI is not answering: networks are from the last successful load.':
    'LI.FI не отвечает: список сетей взят из последней удачной загрузки.',
  Retry: 'Повторить',
  ' and ': ' и ',
  'Best rate': 'Лучший курс',
  ' — view only, reconnect to sign': ' — только просмотр, переподключите для подписи',
  'No wallet connected — quotes use a stand-in address': 'Кошелёк не подключён — котировки считаются для адреса-заглушки',
  'Connect wallet': 'Подключить кошелёк',
  'view only': 'только просмотр',
  Settings: 'Настройки',
  'Compares {count} services side by side. Swap signs the route from your wallet after checking the contract and simulating it; the site button opens the service itself.':
    'Сравнивает {count} сервисов. «Обменять» подписывает маршрут из вашего кошелька после проверки контракта и симуляции; кнопка сайта открывает сам сервис.',
  Slippage: 'Проскальзывание',
  'Max service fee': 'Макс. комиссия сервиса',
  'NEAR Intents API key': 'API-ключ NEAR Intents',
  'From partners.near-intents.org — lowers its fee': 'С partners.near-intents.org — снижает его комиссию',
  'You send': 'Отдаёте',
  'on {chain}': 'в сети {chain}',
  'Loading…': 'Загрузка…',
  Balance: 'Баланс',
  Max: 'Макс.',
  'This token is {status} — check the address.': 'Токен {status} — проверьте адрес.',
  verified: 'проверен',
  unverified: 'не проверен',
  flagged: 'помечен как подозрительный',
  'Swap direction': 'Поменять направление',
  'You receive': 'Получаете',
  'Send to another address': 'Отправить на другой адрес',
  'Receiver on {chain}': 'Получатель в сети {chain}',
  '{name} address of the receiver': 'Адрес {name} получателя',
  'Not a valid {name} address.': 'Неверный адрес {name}.',
  'Not a valid {name} address (or a checksum typo).': 'Неверный адрес {name} (или опечатка в контрольной сумме).',
  'Funds sent to a wrong address cannot be recovered.': 'Средства, отправленные на неверный адрес, не вернуть.',
  '{name} address': 'Адрес {name}',
  'Your {name} address — for quotes, payouts and refunds': 'Ваш адрес {name} — для котировок, выплат и возвратов',
  'Also check on their own sites': 'Проверьте и на сайтах сервисов',
  'no fee on its own site': 'без комиссии на своём сайте',
  'LI.FI without the 0.25% fee': 'LI.FI без комиссии 0,25%',

  // ---------- results ----------
  Routes: 'Маршруты',
  'Asking {count} more {services}…': 'Опрашиваю ещё {count} {services}…',
  'Updated {time}': 'Обновлено в {time}',
  History: 'История',
  Refresh: 'Обновить',
  'Enter an amount to compare routes.': 'Введите сумму, чтобы сравнить маршруты.',
  'Searching…': 'Поиск…',
  'No route yet — enter your {name} address; some services need it to quote.':
    'Маршрутов пока нет — введите свой адрес {name}: некоторым сервисам он нужен для котировки.',
  'No route under your fee limit.': 'Нет маршрутов в пределах вашего лимита комиссии.',
  'Quoted for a placeholder {name} address — enter yours to deposit or swap.':
    'Котировки посчитаны для адреса-заглушки {name} — введите свой, чтобы отправить депозит или обменять.',
  'Quoted for a placeholder {name} address.': 'Котировки посчитаны для адреса-заглушки {name}.',
  'Swap here': 'Обмен здесь',
  'signed from your wallet after the contract check and simulation': 'подпись из вашего кошелька после проверки контракта и симуляции',
  'None of these services can be signed here for this pair.': 'Для этой пары здесь нельзя подписать ни один из сервисов.',
  'This wallet is view only — reconnect it (Exchange → Wallet Connect) to swap':
    'Кошелёк только для просмотра — переподключите его (Exchange → Wallet Connect), чтобы обменять',
  'Send from your own wallet': 'Отправка из своего кошелька',
  'enter the {chain} receiver address': 'введите адрес получателя в сети {chain}',
  "On the service's site": 'У самого сервиса',
  'opens the service with the pair filled in — in its tab here or on its own site':
    'открывает сервис с выбранной парой — во вкладке программы или на его сайте',
  'Opens its tab here with this pair': 'Открывает его вкладку в программе с этой парой',
  'Opens the site in the browser': 'Открывает сайт в браузере',
  "Nothing extra on the services' own sites.": 'На сайтах сервисов ничего дополнительного.',
  'Over your {cap}% fee limit ({count})': 'Выше вашего лимита комиссии {cap}% ({count})',
  '{provider} via {via}: {amount} {symbol}, fee {fee}%': '{provider} через {via}: {amount} {symbol}, комиссия {fee}%',
  'No route from {count} {services}': 'Нет маршрута у {count} {services}',
  'Net = amount received minus gas and fees paid on top. When routes are within {pct}% of each other, the more reliable service is recommended. Quotes move every few seconds.':
    'Итого = полученная сумма минус газ и комиссии, оплачиваемые сверху. Если маршруты отличаются меньше чем на {pct}%, рекомендуется более надёжный сервис. Котировки меняются каждые несколько секунд.',

  // ---------- route card ----------
  Recommended: 'Рекомендуется',
  'Most received': 'Больше всего',
  '0% fee': 'Комиссия 0%',
  'Proven: long record and heavy volume': 'Проверенный: долгая история и большие объёмы',
  'Established, but newer or thinner liquidity': 'Известный, но новее или с меньшей ликвидностью',
  'Little known — check before large amounts': 'Малоизвестный — проверьте перед крупными суммами',
  'Estimate · site only': 'Оценка · только на сайте',
  'Too good to be true': 'Слишком хорошо, чтобы быть правдой',
  'Loses {pct}%': 'Потери {pct}%',
  'Thin liquidity': 'Мало ликвидности',
  'The {step} transaction was cancelled or replaced in the wallet.': 'Транзакция ({step}) отменена или заменена в кошельке.',
  'Sent, but the network does not show the transaction yet. Do not send it again: look at it in the explorer; the history goes on following it.':
    'Отправлено, но сеть пока не показывает транзакцию. Не отправляйте ещё раз: посмотрите её в обозревателе, а история продолжит за ней следить.',
  'The approval is in. It took a while, so the quote was renewed: check the amounts and confirm the swap.':
    'Разрешение выдано. Это заняло время, поэтому котировка обновлена: проверьте суммы и подтвердите обмен.',
  'the price of {symbol} is unknown now, so the fee cannot be checked — try again in a minute':
    'цена {symbol} сейчас неизвестна, поэтому комиссию не проверить — попробуйте через минуту',
  'in vaults: {amount}': 'в хранилищах: {amount}',
  '{symbol} pool: {amount}, this swap is {pct}% of it': 'пул {symbol}: {amount}, ваш обмен — {pct}% от него',
  via: 'через',
  'Review and sign this route from your wallet': 'Проверить и подписать маршрут из кошелька',
  Swap: 'Обменять',
  'Get the address and memo to send from your own wallet': 'Получить адрес и memo для отправки из своего кошелька',
  Deposit: 'Депозит',
  'What arrives, minus gas and fees paid on top': 'Что придёт, минус газ и комиссии сверху',
  '{amount} ({pct}%) less than the {input} you give': 'На {amount} ({pct}%) меньше, чем вы отдаёте ({input})',
  '{amount} less than the best route': 'На {amount} меньше, чем у лучшего маршрута',
  Rate: 'Курс',
  Net: 'Итого',
  'Service fee': 'Комиссия сервиса',
  'Not quoted by the service; typical gas on this chain': 'Сервис не указал; обычный газ в этой сети',
  Gas: 'Газ',
  Extra: 'Доп.',
  Time: 'Время',
  Less: 'Скрыть',
  Details: 'Подробнее',
  'Minimum received: {amount} {symbol}': 'Минимум к получению: {amount} {symbol}',
  '(already deducted)': '(уже вычтено)',
  '(paid on top)': '(оплачивается сверху)',
  '* Service fee {note}.': '* Комиссия сервиса: {note}.',
  'Reliability: {level}.': 'Надёжность: {level}.',
  'Show less': 'Свернуть',
  'Show more ({count})': 'Показать ещё ({count})',
  'not disclosed': 'не раскрыта',
  '{n} s': '{n} с',
  '{n} min': '{n} мин',
  '{n} h': '{n} ч',

  // ---------- services ----------
  '0% with an API key; the public API adds its own': '0% с API-ключом; публичный API добавляет свою',
  '0% same-token bridging, 0.01% stables, up to 0.15% others': '0% перевод того же токена, 0,01% стейблкоины, до 0,15% остальное',
  '0%, same chain only': '0%, только в одной сети',
  '0.003% stable pairs, 0.02% others, same chain only': '0,003% пары стейблкоинов, 0,02% остальное, только в одной сети',
  '0.04% + a fixed fee in the native coin': '0,04% + фиксированная комиссия в нативной монете',
  '0.25% without a key; 0.01% stables / 0.20% others with one': '0,25% без ключа; с ключом 0,01% стейблкоины / 0,20% остальное',
  'none; pool and outbound fees are in the price': 'нет; комиссии пула и отправки уже в цене',
  '0.25% (jumper.xyz: none)': '0,25% (jumper.xyz: нет)',
  'none — site only': 'нет — только на сайте',
  'no interface fee; the pool fee and outbound gas are already out of the amount':
    'без комиссии интерфейса; комиссия пула и газ отправки уже вычтены из суммы',
  'without an API key; lower with a free partner key': 'без API-ключа; ниже с бесплатным партнёрским ключом',
  'public API; 0% with a Socket API key': 'публичный API; 0% с API-ключом Socket',
  'Estimate: the LI.FI route without its 0.25% fee. Available only on jumper.xyz (closed source, flagged by some antivirus).':
    'Оценка: маршрут LI.FI без его комиссии 0,25%. Доступен только на jumper.xyz (закрытый код, некоторые антивирусы его помечают).',
  'Network fee (from the sold amount)': 'Комиссия сети (из проданной суммы)',
  'deBridge fee': 'Комиссия deBridge',
  'Solver margin and costs': 'Маржа и расходы солвера',
  'Relayer (bridge cost)': 'Релейер (стоимость моста)',
  'Relay fee': 'Комиссия Relay',
  'Socket fee': 'Комиссия Socket',
  'Pool liquidity fee': 'Комиссия ликвидности пула',
  'Outbound network fee': 'Комиссия сети за отправку',
  'CoW batch auction': 'пакетный аукцион CoW',
  'NEAR Intents solvers': 'солверы NEAR Intents',
  'Streams {parts} over about {minutes} min; any part that cannot fill within your slippage is refunded.':
    'Поток: {parts} примерно за {minutes} мин; часть, которая не уложится в ваше проскальзывание, вернётся.',

  // ---------- why a service has no route ----------
  'needs a {chain} sender address': 'нужен адрес отправителя в сети {chain}',
  'needs a {chain} receiver address': 'нужен адрес получателя в сети {chain}',
  'too many requests right now — try Refresh in a minute': 'слишком много запросов — нажмите «Обновить» через минуту',
  '{chain} is not supported': 'сеть {chain} не поддерживается',
  '{symbol} on {chain} is not supported': '{symbol} в сети {chain} не поддерживается',
  '{symbol} on {chain} has no open pool': 'для {symbol} в сети {chain} нет открытого пула',
  'selling native {symbol} needs wrapping first': 'для продажи нативного {symbol} его сначала нужно обернуть',
  'same-chain swaps only': 'только обмены в одной сети',
  'cross-chain only': 'только между сетями',
  'chain not supported': 'сеть не поддерживается',
  'native {symbol} is not mapped for deBridge': 'нативный {symbol} не сопоставлен для deBridge',
  'native {symbol} is not mapped for Socket': 'нативный {symbol} не сопоставлен для Socket',
  'no quote': 'нет котировки',
  'no route': 'нет маршрута',
  'incomplete quote': 'неполная котировка',

  // ---------- token picker ----------
  Close: 'Закрыть',
  'Search network': 'Поиск сети',
  'Search by name, symbol or paste an address': 'Поиск по названию, символу или вставьте адрес',
  'Loading tokens…': 'Загрузка токенов…',
  'No tokens found.': 'Токены не найдены.',

  // ---------- history ----------
  'Swap history': 'История обменов',
  'No swaps yet. Swaps signed here are listed with their transactions.': 'Обменов пока нет. Обмены, подписанные здесь, появятся вместе с транзакциями.',
  'Stored on this computer in data/exchange-history.json.': 'Хранится на этом компьютере в data/exchange-history.json.',
  Sending: 'Отправка',
  'In progress': 'В процессе',
  Completed: 'Завершён',
  Refunded: 'Возвращён',
  Failed: 'Ошибка',
  Cancelled: 'Отменён',
  reset: 'сброс',
  approve: 'одобрение',
  swap: 'обмен',
  'to {address}': 'на {address}',
  'minimum {amount} {symbol}': 'минимум {amount} {symbol}',
  'track transfer': 'отследить перевод',
  payout: 'выплата',
  refund: 'возврат',
  'network fee {amount} {symbol}': 'комиссия сети {amount} {symbol}',
  'returned {amount} {symbol}': 'вернулось {amount} {symbol}',
  Export: 'Экспорт',
  'Saved: {path}': 'Сохранено: {path}',
  'The file was not saved: {reason}': 'Файл не сохранён: {reason}',
  'close the file in Excel and try again': 'закройте этот файл в Excel и попробуйте ещё раз',
  'Show more ({n} left)': 'Показать ещё (осталось {n})',
  'another coin arrived than the one asked for': 'пришла не та монета, что запрошена',
  'the network never saw this transaction: check its ID': 'сеть так и не увидела эту транзакцию: проверьте её ID',
  'the network does not show this transaction: it may have been replaced in the wallet — check the explorer':
    'сеть не показывает эту транзакцию: возможно, её заменили в кошельке — проверьте в обозревателе',
  // How the services name the stages of a transfer.
  waiting: 'ожидание',
  depositing: 'депозит подтверждается',
  pending: 'в обработке',
  submitted: 'выплата отправлена',
  processing: 'в обработке',
  'pending deposit': 'ожидание депозита',
  'known deposit tx': 'депозит замечен',
  inflight: 'в пути между сетями',
  confirming: 'подтверждается',
  'payload stored': 'доставлено, ждёт исполнения',
  Created: 'ордер создан',
  PENDING: 'в обработке',
  WAIT_SOURCE_CONFIRMATIONS: 'ждём подтверждений исходной сети',
  WAIT_DESTINATION_TRANSACTION: 'ждём выплату в сети получателя',

  // ---------- history export: column titles ----------
  Date: 'Дата',
  Ended: 'Завершён',
  Status: 'Статус',
  Service: 'Сервис',
  'From network': 'Из сети',
  'Coin sent': 'Отдано: монета',
  'Amount sent': 'Отдано: сумма',
  'Sent, $': 'Отдано, $',
  'To network': 'В сеть',
  'Coin received': 'Получено: монета',
  Received: 'Получено: сумма',
  'Expected by the quote': 'Ожидалось по котировке',
  'Expected, $': 'Ожидалось, $',
  'Minimum by the quote': 'Минимум по котировке',
  'Network fee': 'Комиссия сети',
  'Fee coin': 'Монета комиссии',
  Returned: 'Вернулось',
  Sender: 'Отправитель',
  'Sending TX': 'TX отправки',
  'Payout TX': 'TX выплаты',
  'Refund TX': 'TX возврата',
  'Approval TX': 'TX одобрения',
  'Approval reset TX': 'TX сброса одобрения',
  'Deposit address': 'Адрес депозита',
  'Tracking page': 'Страница отслеживания',
  'Contract of the coin sent': 'Контракт отданной монеты',
  'Contract of the coin received': 'Контракт полученной монеты',
  Note: 'Примечание',
  'Record number': 'Номер записи',

  // ---------- swap dialog ----------
  'Confirm swap': 'Подтверждение обмена',
  'Building the transaction and simulating it…': 'Собираю транзакцию и симулирую её…',
  '{usd} on {chain}': '{usd} в сети {chain}',
  'at least {amount} on {chain}': 'не меньше {amount} в сети {chain}',
  Receiver: 'Получатель',
  'Not the sending wallet — check every character.': 'Это не кошелёк-отправитель — проверьте каждый символ.',
  Contract: 'Контракт',
  "✓ on {provider}'s published list": '✓ в опубликованном списке {provider}',
  Route: 'Маршрут',
  'plus a fee of {amount} {symbol} paid on top': 'плюс комиссия {amount} {symbol} сверху',
  'Reset the old approval to 0': 'Сбросить старое одобрение до 0',
  'Approve exactly the amount': 'Одобрить ровно эту сумму',
  'Swap / bridge': 'Обмен / перевод',
  'confirm in wallet…': 'подтвердите в кошельке…',
  'waiting for the block…': 'жду блок…',
  done: 'готово',
  'Full simulation is not available on {chain}; the swap is dry-run right before it is sent.':
    'Полная симуляция в сети {chain} недоступна; обмен проверяется пробным вызовом прямо перед отправкой.',
  'Simulated from your wallet: you receive {amount} {symbol}.': 'Симуляция из вашего кошелька: вы получите {amount} {symbol}.',
  'Simulated from your wallet: approval and transaction go through.': 'Симуляция из вашего кошелька: одобрение и транзакция проходят.',
  'Simulation failed — nothing will be sent: {reason}': 'Симуляция не прошла — ничего не будет отправлено: {reason}',
  'I checked the receiver {address} on {chain} — funds sent there cannot be returned.':
    'Я проверил получателя {address} в сети {chain} — отправленное туда не вернуть.',
  'You receive {pct}% less than you send in value. I understand.': 'Вы получаете на {pct}% меньше по стоимости, чем отдаёте. Я понимаю.',
  'Large amount: consider a small test swap on this route first.': 'Крупная сумма: сначала стоит сделать небольшой пробный обмен по этому маршруту.',
  'Sent. Waiting for {chain} to receive it{detail}… You can close this window; the transfer continues.':
    'Отправлено. Жду поступления в сети {chain}{detail}… Окно можно закрыть — перевод продолжится.',
  'Done — the funds have arrived.': 'Готово — средства пришли.',
  'The transfer was not filled and was refunded to your wallet.': 'Перевод не исполнен, средства возвращены в ваш кошелёк.',
  'Approve and swap ({count} transactions)': 'Одобрить и обменять ({count} транзакции)',
  'Try again': 'Повторить',
  Cancel: 'Отмена',
  'Not enough {symbol}: the wallet holds {held}, the swap needs {needed}.':
    'Не хватает {symbol}: в кошельке {held}, для обмена нужно {needed}.',
  "Not enough {symbol} for the amount plus the service's fixed fee.": 'Не хватает {symbol} на сумму вместе с фиксированной комиссией сервиса.',
  'The wallet has {spare} {symbol} left for gas; about {needed} is needed.': 'На газ в кошельке остаётся {spare} {symbol}; нужно около {needed}.',
  "The transfer failed on {provider}'s side: {detail}": 'Перевод не удался на стороне {provider}: {detail}',
  'Cancelled in the wallet. Nothing more was sent.': 'Отменено в кошельке. Больше ничего не отправлено.',
  'the wallet does not hold enough {symbol} for this amount.': 'в кошельке не хватает {symbol} на эту сумму.',
  'the {symbol} approval is missing or too small.': 'одобрения на {symbol} нет или оно слишком мало.',
  'The {step} transaction reverted ({hash}).': 'Транзакция «{step}» отменена сетью ({hash}).',
  'The connected wallet changed — review the swap again.': 'Подключённый кошелёк сменился — проверьте обмен заново.',
  'checking the swap…': 'проверка обмена…',
  'The swap would fail right now ({reason}). It was not sent.': 'Обмен сейчас не пройдёт ({reason}). Он не отправлен.',
  'still in progress after an hour — check the explorer': 'всё ещё в процессе спустя час — проверьте в обозревателе',

  // ---------- why a route cannot be signed here ----------
  'only available on the site': 'доступно только на сайте',
  '{provider} runs on its own site': '{provider} работает на своём сайте',
  'sending from this network is not supported here yet': 'отправка из этой сети здесь пока не поддерживается',
  '{chain} is not enabled in the wallet connection': 'сеть {chain} не включена в подключении кошелька',
  'connect a wallet first': 'сначала подключите кошелёк',
  'not enough {symbol} in the wallet': 'в кошельке не хватает {symbol}',
  'Relay quoted a different receiver': 'Relay указал другого получателя',
  'this Relay route needs a signature — use relay.link': 'этому маршруту Relay нужна подпись — используйте relay.link',
  'Relay returned {count} transactions; expected one': 'Relay вернул {count} транзакций вместо одной',
  'Relay transaction is for another chain': 'транзакция Relay для другой сети',
  'Relay did not return a request id to track': 'Relay не вернул идентификатор запроса для отслеживания',
  'Socket quoted a different receiver': 'Socket указал другого получателя',
  'Socket returned no route': 'Socket не вернул маршрут',
  'Socket route of kind {kind} is not supported': 'маршрут Socket типа {kind} не поддерживается',
  'Socket returned no transaction': 'Socket не вернул транзакцию',
  'KyberSwap returned no route': 'KyberSwap не вернул маршрут',
  'KyberSwap did not build a transaction': 'KyberSwap не собрал транзакцию',
  'this deBridge route swaps first — open it on app.debridge.finance': 'этот маршрут deBridge сначала меняет токен — откройте его на app.debridge.finance',
  'deBridge order gives a different token': 'ордер deBridge отдаёт другой токен',
  'deBridge order gives a different amount': 'ордер deBridge отдаёт другую сумму',
  'deBridge order pays a different receiver': 'ордер deBridge платит другому получателю',
  'deBridge order is controlled by another address': 'ордером deBridge управляет другой адрес',
  'deBridge order can be changed by another address': 'ордер deBridge может изменить другой адрес',
  'deBridge order carries a call on the destination chain': 'ордер deBridge содержит вызов в сети назначения',
  'deBridge order refunds to another address': 'ордер deBridge возвращает средства на другой адрес',
  'deBridge order targets another chain': 'ордер deBridge направлен в другую сеть',
  'LI.FI returned no route': 'LI.FI не вернул маршрут',
  'multi-step LI.FI route — use the LI.FI tab': 'многошаговый маршрут LI.FI — используйте вкладку LI.FI',
  'LI.FI returned no transaction': 'LI.FI не вернул транзакцию',
  'LI.FI built the transaction for another sender': 'LI.FI собрал транзакцию для другого отправителя',
  'LI.FI quoted a different receiver': 'LI.FI указал другого получателя',
  'sender and receiver addresses are required': 'нужны адреса отправителя и получателя',
  '{provider} cannot be executed here': '{provider} нельзя исполнить здесь',
  'transaction is for another chain': 'транзакция для другой сети',
  '{provider} asked to call {address}, which is not one of its contracts': '{provider} просит вызвать {address}, но это не его контракт',
  '{provider} did not name a contract to approve': '{provider} не указал контракт для одобрения',
  '{provider} asked to approve {address}, which is not one of its contracts': '{provider} просит одобрить {address}, но это не его контракт',
  'the transaction sends more native coin than the swap needs': 'транзакция отправляет больше нативной монеты, чем нужно для обмена',
  'fixed fee of {usd}$ is unusually high': 'фиксированная комиссия {usd}$ необычно высока',
  'minimum received is above the quote': 'минимум к получению выше котировки',
  'no minimum amount to receive': 'нет минимальной суммы к получению',

  // ---------- deposit by hand ----------
  '<hex from step {n}>': '<hex из шага {n}>',
  copied: 'скопировано',
  copy: 'копировать',
  'Send exactly': 'Отправьте ровно',
  '{usd} from your own {chain} wallet; the network fee is paid on top': '{usd} из своего кошелька {chain}; комиссия сети оплачивается сверху',
  'With the memo (OP_RETURN)': 'С memo (OP_RETURN)',
  'at least {amount} on {chain}, to': 'не меньше {amount} в сети {chain}, на адрес',
  Timing: 'Сроки',
  'Quote expired': 'Котировка устарела',
  'Send within {time}': 'Отправьте в течение {time}',
  'then about {time} to arrive{parts}; fee rate at least {rate} {units}': 'затем около {time} до поступления{parts}; ставка комиссии не ниже {rate} {units}',
  'then about {time} to arrive{parts}; network fee at least {rate} {units} in all': 'затем около {time} до поступления{parts}; комиссия сети не ниже {rate} {units} за всю транзакцию',
  'nothing was paid out: the deposit did not cover the network fees': 'ничего не выплачено: депозит не покрыл комиссии сети',
  'the amount is below the minimum of {min} {symbol}': 'сумма меньше минимальной: {min} {symbol}',
  'Electrum reads the amount in the unit it shows, mBTC at first: set Preferences → Base unit → BTC before pasting, and check the amount.':
    'Electrum читает сумму в той единице, которую показывает, а по умолчанию это mBTC: перед вставкой выберите Настройки → Базовая единица → BTC и проверьте сумму.',
  'The memo must be in the transaction.': 'Memo должно быть в транзакции.',
  'Send from your own wallet, not from an exchange.': 'Отправляйте со своего кошелька, а не с биржи.',
  'Refunds — when the price moves past your {pct}% slippage or the memo is wrong — go to the address of the transaction’s first input, one of your wallet’s addresses. That input must be an ordinary single-signature address: a bare multisig one is not credited.':
    'Возвраты — если цена уйдёт дальше вашего проскальзывания {pct}% или memo неверно — идут на адрес первого входа транзакции, то есть на один из адресов вашего кошелька. Этот вход должен быть обычным адресом с одной подписью: голый multisig сеть не засчитает.',
  'Refunds — when the price moves past your {pct}% slippage or the memo is wrong — go back to the sending address.':
    'Возвраты — если цена уйдёт дальше вашего проскальзывания {pct}% или memo неверно — идут на адрес отправителя.',
  'Send once, before the timer runs out.': 'Отправьте один раз, пока не истёк таймер.',
  'The vault changes from time to time; never reuse this address later — open a new deposit instead.':
    'Хранилище время от времени меняется; не используйте этот адрес повторно — откройте новый депозит.',
  'Large amount: send a small test deposit first.': 'Крупная сумма: сначала отправьте небольшой пробный депозит.',
  'Commands for the {wallet} console (Window → Console)': 'Команды для консоли {wallet} (Окно → Консоль)',
  'Unlock the wallet first if it is encrypted (walletpassphrase). In step 4 check that one output pays {amount} {symbol} to {vault} and one is nulldata (OP_RETURN) with the memo hex; only then send.':
    'Если кошелёк зашифрован, сначала разблокируйте его (walletpassphrase). На шаге 4 проверьте, что один выход платит {amount} {symbol} на {vault}, а другой — nulldata (OP_RETURN) с hex memo; только потом отправляйте.',
  'For {wallet}: paste into "Pay to"': 'Для {wallet}: вставьте в поле «Pay to» (Оплатить)',
  'Two lines, one output each: the vault with the amount, and the memo as an OP_RETURN output of 0. To choose which address pays (and so gets any refund), pick its coins on the Coins tab first (Spend). Before signing, check the preview shows both outputs.':
    'Две строки — два выхода: хранилище с суммой и memo как выход OP_RETURN на 0. Чтобы выбрать, с какого адреса платить (и куда придёт возможный возврат), сначала отметьте его монеты на вкладке «Coins» (Spend). Перед подписью проверьте в предпросмотре, что выходов два.',
  'After sending: your transaction ID': 'После отправки: ID вашей транзакции',
  'New quote': 'Новая котировка',
  'Enter your {chain} receiver address first': 'Сначала введите адрес получателя в сети {chain}',
  'The memo is {bytes} bytes, more than the chain can carry': 'Memo занимает {bytes} байт — больше, чем вмещает сеть',

  // ---------- Maya Protocol / THORChain ----------
  stream: 'поток',
  '{provider} pools, {parts}': 'пулы {provider}, {parts}',
  '{provider} pools': 'пулы {provider}',
  'One swap at once: large amounts lose more to pool slippage than a stream.':
    'Один обмен сразу: крупные суммы теряют на проскальзывании в пуле больше, чем при потоке.',
  "{provider}'s vaults hold only {held} {symbol} on {chain}, less than this payout: it completes only as arbitrage refills them, and whatever does not fill is refunded. Split it into smaller swaps over time.":
    'В хранилищах {provider} всего {held} {symbol} в сети {chain} — меньше этой выплаты: обмен пройдёт только по мере пополнения арбитражем, а неисполненное вернётся. Разбейте сумму на несколько обменов с перерывами.',
  "{provider}'s {symbol} pool holds only {amount}, and this swap is {pct}% of it. The network splits it into parts and relies on arbitrage to bring the price back between them; whatever cannot fill within your price limit is refunded in the coin you sent. Smaller swaps are safer.":
    'В пуле {symbol} у {provider} всего {amount}, а ваш обмен — {pct}% от него. Сеть делит обмен на части и рассчитывает, что между ними арбитраж вернёт цену; то, что не исполнится в пределах вашего лимита цены, вернётся в той монете, которую вы отправили. Меньшие обмены надёжнее.',
  "no wallet connection: send to the network's vault with the memo shown": 'без подключения кошелька: отправьте в хранилище сети с указанным memo',
  '{chain} is not a {provider} deposit chain': 'сеть {chain} не подходит для депозита в {provider}',
  '{provider} publishes no {chain} vault right now': '{provider} сейчас не публикует хранилище для сети {chain}',
  '{provider} has halted {chain} — do not send anything now': '{provider} остановил сеть {chain} — сейчас ничего не отправляйте',
  '{provider} has halted {chain}, where the payout goes — try later': '{provider} остановил сеть {chain}, куда идёт выплата — попробуйте позже',
  'The quote names a different vault than {provider} publishes — try again in a minute':
    'В котировке другое хранилище, чем публикует {provider} — попробуйте через минуту',
  "The amount is below {provider}'s minimum for this swap ({amount} {symbol})": 'Сумма меньше минимума {provider} для этого обмена ({amount} {symbol})',
  'Unexpected memo from {provider} ({memo}) — not sending': 'Неожиданное memo от {provider} ({memo}) — не отправляю',
  '{provider} has no router listed here for {chain}': 'для сети {chain} у {provider} нет роутера в нашем списке',
  '{provider} named router {address}, not the one on its published list — not sending':
    '{provider} указал роутер {address}, которого нет в опубликованном списке — не отправляю',
  'the quote is about to expire — try again': 'котировка вот-вот истечёт — попробуйте ещё раз',
  'part was refunded': 'часть вернулась',
  'waiting for the network to see the deposit': 'жду, пока сеть увидит депозит',
  swapping: 'идёт обмен',
  'sending the payout': 'отправляется выплата',
  'Deposit to {provider}': 'Депозит в {provider}',
  "Getting a fresh quote and {provider}'s current vault…": 'Получаю свежую котировку и текущее хранилище {provider}…',
  "To {provider}'s vault": 'В хранилище {provider}',
  '✓ an active {provider} vault, the chain is not halted': '✓ действующее хранилище {provider}, сеть не остановлена',
  'Without it {provider} cannot tell what to do and refunds the deposit minus fees. A wallet that cannot add OP_RETURN data will not work.':
    'Без него {provider} не поймёт, что делать, и вернёт депозит за вычетом комиссий. Кошелёк, который не умеет добавлять данные OP_RETURN, не подойдёт.',
  'txid, to follow the swap on {tracker}': 'txid — чтобы следить за обменом на {tracker}',
  'Track on {tracker}': 'Отследить на {tracker}',
  'I sent it — follow the swap': 'Отправил — следить за обменом',
  '{provider} refunded the deposit to the sending address.': '{provider} вернул депозит на адрес отправителя.',
  'Following the swap{detail}… You can close this window; it stays in History.':
    'Слежу за обменом{detail}… Окно можно закрыть — обмен останется в Истории.',

  // ---------- Across, Velora, LlamaSwap ----------
  'meta-aggregator, no fee of its own': 'мета-агрегатор, без своей комиссии',
  "none; the relayer's capital fee is about 0.01%": 'нет; комиссия релейера за капитал около 0,01%',
  'none, same chain only': 'нет, только в одной сети',
  "the relayer's capital fee; Across itself takes none": 'комиссия релейера за капитал; сам Across ничего не берёт',
  'none; positive slippage also goes to you': 'нет; положительное проскальзывание тоже достаётся вам',
  'Across, with a swap': 'Across, с обменом',
  'This route swaps tokens first; it is signed on app.across.to.': 'Этот маршрут сначала меняет токен; он подписывается на app.across.to.',
  'Relayer capital fee': 'Комиссия релейера за капитал',
  'Destination gas': 'Газ в сети назначения',
  'expired — Across refunds it to your wallet': 'истёк — Across вернёт средства в ваш кошелёк',
  'this Across route swaps first — open it on app.across.to': 'этот маршрут Across сначала меняет токен — откройте его на app.across.to',
  'Across returned no transaction': 'Across не вернул транзакцию',
  'Across quoted another output token': 'Across указал другой токен на выходе',
  'Across asked for an unexpected call': 'Across запросил неожиданный вызов',
  'Across deposit takes a different token': 'депозит Across берёт другой токен',
  'Across deposit goes to another SpokePool': 'депозит Across идёт в другой SpokePool',
  'Across deposit is credited to another address': 'депозит Across записан на другой адрес',
  'Across deposit pays a different receiver': 'депозит Across платит другому получателю',
  'Across deposit pays a different token': 'депозит Across выплачивает другой токен',
  'Across deposit takes a different amount': 'депозит Across берёт другую сумму',
  'Across deposit promises a different amount': 'депозит Across обещает другую сумму',
  'Across deposit targets another chain': 'депозит Across направлен в другую сеть',
  'Across deposit carries a call on the destination chain': 'депозит Across содержит вызов в сети назначения',
  'Across asked to approve another contract': 'Across просит одобрить другой контракт',
  'Velora returned no route': 'Velora не вернула маршрут',
  'Velora named a contract that is not Augustus v6.2': 'Velora указала контракт, который не Augustus v6.2',
  'Velora added a partner fee': 'Velora добавила партнёрскую комиссию',
  'Velora did not build a transaction': 'Velora не собрала транзакцию',
  'Sushi did not build a transaction': 'Sushi не собрал транзакцию',
  'Sushi named a contract that is not its RedSnwapper': 'Sushi указал контракт, который не его RedSnwapper',
  'none (Metis), within Solana only — site': 'нет (Metis), только внутри Solana — на сайте',
  'none, within Sui only — site': 'нет, только внутри Sui — на сайте',
  '0–0.1% by route, read from each quote — site': '0–0,1% в зависимости от маршрута, берётся из котировки — на сайте',
  'swaps within Solana only': 'только обмены внутри Solana',
  'swaps within Sui only': 'только обмены внутри Sui',
  'swaps within Starknet only': 'только обмены внутри Starknet',
  'used for Starknet and TON routes only': 'используется только для маршрутов со Starknet и TON',
  'Fibrous router fee is {pct}% — not used': 'Комиссия роутера Fibrous {pct}% — не используется',
  'Fibrous router fee (taken on-chain)': 'Комиссия роутера Fibrous (берётся в сети)',
  'Fibrous returned {count} calls; expected an approval and a swap': 'Fibrous вернул {count} вызовов; ожидались разрешение и обмен',
  'Fibrous added an unexpected call': 'Fibrous добавил лишний вызов',
  "The approval is not to Fibrous' router": 'Разрешение выдаётся не роутеру Fibrous',
  "The swap does not go to Fibrous' router": 'Обмен идёт не через роутер Fibrous',
  'Fibrous swap data is too short': 'Данные обмена Fibrous слишком короткие',
  'Fibrous has no route for this amount right now': 'У Fibrous сейчас нет маршрута для этой суммы',
  'Fibrous swap data is not readable': 'Данные обмена Fibrous не читаются',
  "✓ Fibrous' router; every call checked": '✓ роутер Fibrous; каждый вызов проверен',
  'Ekubo pools ({splits} splits, up to {hops} hops)': 'пулы Ekubo ({splits} частей, до {hops} шагов)',
  "0.15% router fee, read from Fibrous' router and taken off its quotes; within Starknet only — swap here through OneKey": '0,15% — комиссия роутера, читается из контракта Fibrous и вычитается из котировок; только внутри Starknet — обмен здесь через OneKey',
  'none (pool fees are in the price); within Starknet only — site': 'нет (комиссии пулов уже в цене); только внутри Starknet — на сайте',
  'Layerswap fee and network costs': 'комиссия Layerswap и расходы сети',
  'Rhino.fi fee': 'комиссия Rhino.fi',
  'network costs': 'расходы сети',
  'about 0.06%, read from each quote; Starknet and TON routes — site': 'около 0,06%, берётся из каждой котировки; маршруты со Starknet и TON — на сайте',
  '0.07% + network costs, read from each quote; Starknet and TON routes — site':
    '0,07% + расходы сети, берётся из каждой котировки; маршруты со Starknet и TON — на сайте',
  '0.1%, read from each quote; within Starknet only — swap here through OneKey':
    '0,1%, берётся из каждой котировки; только внутри Starknet — обмен здесь через OneKey',
  'With the memo (MemoData)': 'С memo (поле MemoData)',
  'Without it {provider} cannot tell what to do and refunds the deposit minus fees. Put it in the memo field of your XRP wallet (for example Xaman); no destination tag.':
    'Без него {provider} не поймёт, что делать, и вернёт депозит за вычетом комиссий. Вставьте его в поле memo своего XRP-кошелька (например, Xaman); тег назначения не нужен.',
  'The receiving XRP address must already be activated (hold the 1 XRP reserve); send to your own wallet, not to an exchange address that needs a destination tag.':
    'XRP-адрес получателя должен быть уже активирован (держать резерв 1 XRP); отправляйте на свой кошелёк, а не на биржевой адрес, которому нужен тег назначения.',
  // Send from Dash Core
  'Dash Core is still synchronising: {pct}% — wait until Dash-Qt finishes.':
    'Dash Core ещё синхронизируется: {pct}% — дождитесь, пока Dash-Qt закончит.',
  'No wallet is open in Dash-Qt — open one (File → Open Wallet).':
    'В Dash-Qt не открыт ни один кошелёк — откройте его (Файл → Открыть кошелёк).',
  'Dash Core is not ready': 'Dash Core не готов',
  'Have Dash Core? Connect it (Exchange → Connect wallet → Dash Core) to send this deposit from it, without copying anything.':
    'Есть Dash Core? Подключите его (Exchange → Connect wallet → Dash Core), чтобы отправить этот депозит прямо из него, ничего не копируя.',
  'Connect Dash Core': 'Подключить Dash Core',
  'Send from Dash Core': 'Отправить из Dash Core',
  'ready': 'готов',
  'not ready — check': 'не готов — проверить',
  'Reading the wallets…': 'Читаю кошельки…',
  'Choose the sending address': 'Выбрать адрес отправителя',
  'No confirmed DASH on ordinary (X…) addresses in the open wallets.':
    'В открытых кошельках нет подтверждённых DASH на обычных адресах (X…).',
  'Pay from (refunds come back here)': 'Платить с адреса (возврат придёт сюда же)',
  'default wallet': 'кошелёк по умолчанию',
  'not enough': 'не хватает',
  'Masternode collateral (1000 / 4000 DASH coins) is never spent.':
    'Залог мастерноды (монеты ровно 1000 / 4000 DASH) никогда не тратится.',
  'Building…': 'Собираю…',
  'Build the transaction': 'Собрать транзакцию',
  'From': 'С адреса',
  '{n} coins, {total} DASH': 'монет: {n}, всего {total} DASH',
  'Outputs': 'Выходы',
  'change': 'сдача',
  '{rate} duffs per byte': '{rate} duff за байт',
  '✓ Dash Core decoded it: exactly these inputs and outputs, nothing else.':
    '✓ Dash Core разобрал её: ровно эти входы и выходы, ничего лишнего.',
  'Wallet password (unlocks it for one minute, not stored)':
    'Пароль кошелька (открывает его на одну минуту, не сохраняется)',
  'Back': 'Назад',
  'Signing and sending…': 'Подписываю и отправляю…',
  'Sign and send {amount} DASH': 'Подписать и отправить {amount} DASH',
  'Sent from Dash Core.': 'Отправлено из Dash Core.',
  'Dash Core needs the desktop app': 'Dash Core работает только в настольном приложении',
  'The memo is longer than 80 bytes': 'Memo длиннее 80 байт',
  'Dash Core built other inputs than chosen': 'Dash Core собрал другие входы, чем выбраны',
  'The transaction has unexpected outputs': 'В транзакции лишние выходы',
  'The vault output does not pay the quoted amount': 'Выход на хранилище не равен сумме из котировки',
  'The OP_RETURN output does not carry the memo': 'Выход OP_RETURN не содержит memo',
  'The change does not go back to the sending address': 'Сдача уходит не на адрес отправителя',
  'Not enough DASH at this address for the amount and the fee':
    'На этом адресе не хватает DASH на сумму и комиссию',
  'Enter the wallet password': 'Введите пароль кошелька',
  'Dash Core could not sign every input: {error}': 'Dash Core не смог подписать все входы: {error}',
  'The network would reject it: {error}': 'Сеть её не примет: {error}',

  // ---------- Starknet through OneKey ----------
  'Starknet nodes do not answer: {error}': 'Узлы Starknet не отвечают: {error}',
  'AVNU returned {count} calls; expected an approval and a swap':
    'AVNU вернул вызовов: {count}; ожидались разрешение и обмен',
  'AVNU added an unexpected call': 'AVNU добавил неожиданный вызов',
  "The approval is not to AVNU's exchange contract": 'Разрешение выдаётся не контракту обмена AVNU',
  'The approval is not exactly the amount': 'Разрешение не равно сумме обмена',
  "The swap does not go to AVNU's exchange contract": 'Обмен идёт не через контракт обмена AVNU',
  'Unexpected AVNU entry point {name}': 'Неожиданная функция AVNU: {name}',
  'AVNU swap data is too short': 'Данные обмена AVNU слишком короткие',
  'The swap sells another token or amount': 'Обмен продаёт другой токен или другую сумму',
  'The swap buys another token': 'Обмен покупает другой токен',
  'The swap expects another amount than quoted': 'Обмен рассчитан на другую сумму, чем в котировке',
  'The minimum received is outside your slippage': 'Минимум к получению выходит за ваше проскальзывание',
  'The swap pays out to another account': 'Обмен выплачивает на другой счёт',
  'The swap carries an integrator fee': 'В обмен заложена комиссия интегратора',
  'AVNU has no route for this amount right now': 'У AVNU сейчас нет маршрута для этой суммы',
  'AVNU built the swap for another network': 'AVNU собрал обмен для другой сети',
  'OneKey is not connected: Exchange → Connect wallet → OneKey.':
    'OneKey не подключён: Exchange → Connect wallet → OneKey.',
  'The wallet has {spare} {symbol} left for the network fee; about {needed} is needed.':
    'На комиссию сети в кошельке остаётся {spare} {symbol}; нужно около {needed}.',
  'The transaction reverted on Starknet: {reason}': 'Транзакция отменена сетью Starknet: {reason}',
  'Cancelled in OneKey. Nothing was sent.': 'Отменено в OneKey. Ничего не отправлено.',
  'OneKey account': 'Счёт OneKey',
  'OneKey is on another account now. Open the swap again.': 'В OneKey сейчас выбран другой счёт. Откройте обмен заново.',
  'sends and receives': 'отправляет и получает',
  "✓ AVNU's exchange contract; every call checked": '✓ контракт обмена AVNU; каждый вызов проверен',
  'Approve exactly the amount and swap — one transaction in OneKey':
    'Разрешение ровно на сумму и обмен — одна транзакция в OneKey',
  'Swap — one transaction in OneKey': 'Обмен — одна транзакция в OneKey',
  'confirm in OneKey…': 'подтвердите в OneKey…',
  'Simulated from your account: you receive {amount} {symbol}.':
    'Симуляция с вашего счёта: вы получите {amount} {symbol}.',
  'Simulated from your account: the swap goes through.': 'Симуляция с вашего счёта: обмен проходит.',
  'Your Starknet account is not deployed yet: OneKey deploys it with this first transaction, so it cannot be simulated here. OneKey shows the transaction before you confirm.':
    'Ваш счёт Starknet ещё не развёрнут: OneKey развернёт его этой первой транзакцией, поэтому здесь её не просимулировать. OneKey покажет транзакцию перед подтверждением.',
  'The Starknet nodes did not run the simulation ({error}); OneKey shows the transaction before you confirm.':
    'Узлы Starknet не выполнили симуляцию ({error}); OneKey покажет транзакцию перед подтверждением.',
  'The CoinMan tab in OneKey does not answer. Open OneKey and its browser tab with the CoinMan page before you swap.':
    'Вкладка CoinMan в OneKey не отвечает. Перед обменом откройте OneKey и вкладку браузера со страницей CoinMan.',
  'Open OneKey': 'Открыть OneKey',
  'Check the transaction in OneKey and confirm it there.': 'Проверьте транзакцию в OneKey и подтвердите её там.',
  'Sent. Waiting for Starknet to include it… You can close this window; the history follows it.':
    'Отправлено. Ждём включения в блок Starknet… Окно можно закрыть: история проследит за транзакцией.',
  'Done — the swap went through.': 'Готово — обмен прошёл.',
  'Swap in OneKey': 'Обменять в OneKey',
  'connect OneKey first: Exchange → Connect wallet → OneKey': 'сначала подключите OneKey: Exchange → Connect wallet → OneKey',
  'the Starknet address above is not your OneKey account': 'адрес Starknet выше — не ваш счёт OneKey',
  'Keeps {amount} {symbol} for the network fee': 'Оставляет {amount} {symbol} на комиссию сети',
  'Connect OneKey': 'Подключить OneKey',
  'EVM networks': 'сети EVM',
  'No wallets connected yet.': 'Кошельки ещё не подключены.',
  'Add or manage wallets…': 'Добавить или настроить кошельки…',
  'Connect a wallet…': 'Подключить кошелёк…',
  'other networks from the OneKey app': 'другие сети из программы OneKey',
  'Connect OneKey…': 'Подключить OneKey…',
  'OneKey is not connected now — saved addresses only.': 'OneKey сейчас не подключён — только сохранённые адреса.',
  'Connect is off until OneKey has the new CoinMan page: reload the CoinMan tab in OneKey.': '«Подключить» не работает, пока в OneKey старая страница CoinMan: перезагрузите вкладку CoinMan в OneKey.',
  'Used in the app — click to enter another address instead': 'Используется в программе — нажмите, чтобы ввести другой адрес',
  'Click to use this address in the app': 'Нажмите, чтобы использовать этот адрес в программе',
  'Ask OneKey for the address': 'Запросить адрес у OneKey',
  'Confirm in OneKey…': 'Подтвердите в OneKey…',
  'Connect': 'Подключить',
  'to your wallet': 'на ваш кошелёк',
  'to your Dash Core address': 'на ваш адрес в Dash Core',
  'Or pick an address of your Dash Core wallet: the wallet button above.': 'Или выберите адрес своего кошелька Dash Core: кнопка кошелька вверху.',
  'DASH from your Dash-Qt wallets': 'DASH из ваших кошельков Dash-Qt',
  'Connect Dash Core…': 'Подключить Dash Core…',
  '{count} more addresses (fewer coins) are not listed.': 'Ещё {count} адресов (с меньшими суммами) не показаны.',
  'No ordinary (X…) addresses in the open wallets.': 'В открытых кошельках нет обычных адресов (X…).',
  'Dash Core is not connected: Exchange → Connect wallet → Dash Core.': 'Dash Core не подключён: Exchange → Connect wallet → Dash Core.',
  'Dash Core does not answer: start Dash-Qt and wait until it is synchronised.': 'Dash Core не отвечает: запустите Dash-Qt и дождитесь синхронизации.',
  'to your OneKey {network} address': 'на ваш адрес {network} в OneKey',
  'Use the OneKey address': 'Взять адрес из OneKey',
  '— it fills in your addresses.': '— он подставит ваши адреса.',
  'Reload the CoinMan tab in OneKey first': 'Сначала перезагрузите вкладку CoinMan в OneKey',
  'Get the {network} address from OneKey': 'Взять адрес {network} из OneKey',
  'My addresses': 'Мои адреса',
  'OneKey does not give these to apps: copy the address from OneKey (Receive) and save it here once.':
    'OneKey не отдаёт эти адреса программам: скопируйте адрес в OneKey («Получить») и один раз сохраните его здесь.',
  'Remove this address from the list': 'Убрать адрес из списка',
  'Your {name} address': 'Ваш адрес {name}',
  'Name (optional), e.g. OneKey': 'Название (необязательно), например OneKey',
  'Save and use': 'Сохранить и использовать',
  'Add an address…': 'Добавить адрес…',
  'Pick a network.': 'Выберите сеть.',
  'to your saved {network} address': 'на ваш сохранённый адрес {network}',
  'Save to My addresses': 'Сохранить в «Мои адреса»',
  '— then pick it under the wallet button above.': '— потом он выбирается кнопкой кошелька вверху.',
  'Or keep your {name} addresses under the wallet button above (My addresses).':
    'Или сохраните свои адреса {name} под кнопкой кошелька вверху («Мои адреса»).',
  // Private swap (NEAR Confidential Intents)
  'Private swap: the swap runs inside NEAR Intents, so the chain does not link your deposit to the payout. The payout itself, its amount and the receiving address are public.':
    'Приватный обмен: обмен идёт внутри NEAR Intents, поэтому в блокчейне не видно, какой депозит оплатил какую выплату. Сама выплата, её сумма и адрес получателя публичны.',
  'You receive at': 'Получение на',
  'Refund address on {chain}': 'Адрес возврата в {chain}',
  'Your {name} address — the deposit comes back here if the swap fails':
    'Ваш адрес {name} — депозит вернётся сюда, если обмен не пройдёт',
  'Use an address of your own wallet, not an exchange account.':
    'Укажите адрес своего кошелька, а не счёта на бирже.',
  'The payout goes to the same address you send from: a private swap hides nothing then. Receive to another address of yours.':
    'Выплата идёт на тот же адрес, с которого вы отправляете: тогда приватный обмен ничего не скрывает. Получайте на другой свой адрес.',
  'Asking {service} for a deposit address…': 'Запрашиваю у {service} адрес депозита…',
  'To the one-time deposit address': 'На одноразовый адрес депозита',
  'made for this swap only; do not send to it twice':
    'создан только для этого обмена; не отправляйте на него дважды',
  'With the memo': 'С memo',
  'With the memo (type: text)': 'С memo (тип: текст)',
  'Cant withdraw to exchange on stellar': 'NEAR Intents не платит на адреса бирж в Stellar: укажите адрес своего кошелька',
  'no memo in the answer: a Stellar deposit without it would be lost':
    'в ответе нет memo: депозит в Stellar без него пропал бы',
  'the receiving Stellar account is not active yet: send at least 1 XLM to it first':
    'счёт получателя в Stellar ещё не активен: сначала отправьте на него хотя бы 1 XLM',
  'cannot check the receiving Stellar account right now ({status}): try again':
    'сейчас не удаётся проверить счёт получателя в Stellar ({status}): попробуйте ещё раз',
  'the receiving Stellar account has not added {symbol}: add this token in its wallet first':
    'на счёте получателя в Stellar не включён {symbol}: сначала добавьте этот токен в его кошельке',
  'Without it {provider} cannot tell what to do and refunds the deposit minus fees. Put it in the memo field of your Cosmos wallet (for example OneKey or Keplr), exactly as shown.':
    'Без него {provider} не поймёт, что делать, и вернёт депозит за вычетом комиссий. Вставьте его в поле memo кошелька Cosmos (например OneKey или Keplr) точно как показано.',
  'Without the memo the deposit is lost.': 'Без memo депозит потеряется.',
  'then about {time} to arrive': 'затем около {time} до поступления',
  'Refunds go to': 'Возврат на',
  'After sending: your transaction ID (optional)':
    'После отправки: ID вашей транзакции (необязательно)',
  'speeds the swap up; without it NEAR Intents waits for the deposit to show':
    'ускоряет обмен; без него NEAR Intents ждёт, пока депозит появится',
  '{service} refunded the deposit to the refund address.': '{service} вернул депозит на адрес возврата.',
  'The swap failed{detail}.': 'Обмен не удался{detail}.',
  'Get the deposit address': 'Получить адрес депозита',
  // Chainflip
  'only between networks': 'только между сетями',
  'Chainflip pools': 'пулы Chainflip',
  'Chainflip pools, in {count} parts': 'пулы Chainflip, {count} частями',
  'Chainflip warns of little liquidity for this pair right now':
    'Chainflip предупреждает: для этой пары сейчас мало ликвидности',
  '0.10% of the network + 0.05% of the broker; BTC, SOL, TRX, USDT on Tron and others, by a deposit address':
    '0,10% сети + 0,05% посредника; BTC, SOL, TRX, USDT в Tron и другие, через адрес депозита',
  '0.10% of the network and 0.05% of the broker, already taken off': '0,10% сети и 0,05% посредника, уже вычтены',
  'Receiving the deposit': 'Приём депозита',
  'Chainflip network fee': 'Комиссия сети Chainflip',
  'Broker fee (chainflip-broker.io)': 'Комиссия посредника (chainflip-broker.io)',
  'Sending the payout': 'Отправка выплаты',
  'Chainflip broker API key': 'API-ключ посредника Chainflip',
  'Built in; put your own from chainflip-broker.io to use it instead':
    'Уже встроен; можно указать свой с chainflip-broker.io',
  'the Chainflip broker did not accept the API key: put your own free key from chainflip-broker.io in Best Rate settings (gear)':
    'посредник Chainflip не принял API-ключ: вставьте свой бесплатный ключ с chainflip-broker.io в настройках Best Rate (шестерёнка)',
  'no deposit address in the answer': 'в ответе нет адреса депозита',
  'By Chainflip the deposit address does not match the request ({what}). Do not send anything to it.':
    'По данным Chainflip адрес депозита не соответствует запросу ({what}). Ничего на него не отправляйте.',
  'coin to send': 'монета отправки',
  'coin to receive': 'монета получения',
  'receiver': 'получатель',
  'refund address': 'адрес возврата',
  'minimum price': 'минимальная цена',
  'broker fee': 'комиссия посредника',
  'kind of payout': 'вид выплаты',
  'number of parts': 'число частей',
  'closing time': 'срок действия',
  'Chainflip has not confirmed the deposit address. Nothing was sent: try again in a few minutes.':
    'Chainflip не подтвердил адрес депозита. Ничего не отправлено: попробуйте через несколько минут.',
  'the deposit address closes too soon: ask for a new one': 'адрес депозита скоро закроется: запросите новый',
  'Return the coins if the price falls by more than': 'Вернуть монеты, если цена упадёт больше чем на',
  'advised by Chainflip': 'советует Chainflip',
  'The price is fixed only when the deposit is confirmed. A small limit protects the amount but returns the coins more often, less the network fees.':
    'Цена фиксируется, только когда депозит подтверждён. Малый предел защищает сумму, но монеты чаще возвращаются, за вычетом комиссий сети.',
  'Checking the address with the Chainflip network, up to a minute…': 'Сверяю адрес с сетью Chainflip, до минуты…',
  'Checked with the Chainflip network: the address, the receiver, the refund address and the minimum match.':
    'Сверено с сетью Chainflip: адрес, получатель, адрес возврата и минимум совпадают.',
  'see it on Chainflip': 'посмотреть на Chainflip',
  'The address closes on {date}: coins that are confirmed later are lost. Set a normal network fee, not the lowest.':
    'Адрес закроется {date}: монеты, подтверждённые позже, пропадут. Ставьте обычную комиссию сети, а не самую низкую.',
  'waiting for the deposit': 'ожидается депозит',
  'the deposit is being confirmed': 'депозит подтверждается',
  'the payout is on its way': 'выплата в пути',
  'a part was returned to the refund address': 'часть вернулась на адрес возврата',
  'the deposit address has closed and no deposit came': 'адрес депозита закрылся, депозит не пришёл',
  'no wallet connection: send to the address shown, with the memo when there is one':
    'без подключения кошелька: отправьте на показанный адрес, с memo, если он указан',
  'Private swap': 'Приватный обмен',
  'only routes that hide which deposit paid for which payout':
    'только маршруты, скрывающие, какой депозит оплатил какую выплату',
  'NEAR Confidential Intents: solvers settle inside NEAR, so on-chain nobody can tie your deposit to your payout. Your deposit, the payout, its amount and the receiver stay public — use a fresh receiver address.':
    'NEAR Confidential Intents: решатели рассчитываются внутри NEAR, поэтому в блокчейне никто не свяжет ваш депозит с выплатой. Депозит, выплата, её сумма и получатель остаются публичными — получайте на новый адрес.',
  'Private quotes need a NEAR Intents API key (free): get it at':
    'Для приватных котировок нужен API-ключ NEAR Intents (бесплатный): получите его на',
  'and paste it in the settings (gear) → NEAR Intents API key.':
    'и вставьте в настройках (шестерёнка) → «API-ключ NEAR Intents».',
  'no wallet connection: send to the deposit address shown, from any wallet':
    'без подключения кошелька: отправьте на показанный адрес депозита с любого кошелька',
  'Nobody on-chain can tie your deposit to your payout':
    'В блокчейне никто не свяжет ваш депозит с выплатой',
  'Private': 'Приватный',
  'private swaps need a NEAR Intents API key: Best Rate settings (gear)':
    'для приватного обмена нужен API-ключ NEAR Intents: настройки Best Rate (шестерёнка)',
  'NEAR Intents solvers, confidential': 'решатели NEAR Intents, конфиденциально',
  'enter the receiver address': 'введите адрес получателя',
  'less than the quoted amount arrived': 'пришло меньше, чем в котировке',
  'no private swaps': 'нет приватных обменов',
  'deposit address': 'адрес депозита',
  'NEAR Intents did not accept the API key: check it in Best Rate settings (gear)':
    'NEAR Intents не принял API-ключ: проверьте его в настройках Best Rate (шестерёнка)',
  // Private swap through the user's shielded Zcash address
  'Private through Zcash': 'Приватно через Zcash',
  'two swaps with a pause; in between the coins are on your own shielded address':
    'два обмена с паузой; между ними монеты лежат на вашем скрытом адресе',
  'no API key needed': 'API-ключ не нужен',
  'Shows both steps before anything is sent': 'Покажет оба шага до отправки',
  '{amount} {symbol} → ≈ {zec} ZEC to your shielded address':
    '{amount} {symbol} → ≈ {zec} ZEC на ваш скрытый адрес',
  'A pause: the longer, the harder it is to put the two swaps together':
    'Пауза: чем она длиннее, тем труднее связать два обмена',
  'ZEC → {symbol} to a fresh address on {chain}': 'ZEC → {symbol} на новый адрес в сети {chain}',
  'Both swaps together; network fees of your wallets are not in it':
    'Оба обмена вместе; без сетевых комиссий ваших кошельков',
  'The price of ZEC can move during the pause, either way.':
    'За время паузы цена ZEC может измениться в любую сторону.',
  'private through Zcash, step 1 of 2': 'приватно через Zcash, шаг 1 из 2',
  'private through Zcash, step 2 of 2': 'приватно через Zcash, шаг 2 из 2',
  'The ZEC arrive on your shielded address. Then wait: the second step stays above the routes until you make it.':
    'ZEC придут на ваш скрытый адрес. Потом подождите: второй шаг будет ждать над списком маршрутов, пока вы его не сделаете.',
  'you send to a deposit address from your wallet; the ZEC come to your shielded address':
    'вы отправляете монеты из своего кошелька на адрес депозита; ZEC приходят на ваш скрытый адрес',
  'a day or more later you send ZEC from the shielded balance; the coins come to a fresh address; quoted anew at that moment':
    'через день или позже вы отправляете ZEC со скрытого баланса; монеты приходят на новый адрес; цена — на тот момент',
  'Your shielded Zcash address': 'Ваш скрытый адрес Zcash',
  'In your wallet: Zcash → Receive → the address that starts with u1. Not an exchange address.':
    'В кошельке: Zcash → «Получить» → адрес, который начинается с u1. Не адрес биржи.',
  'This address is from my own wallet, and the wallet can send from its shielded balance':
    'Это адрес моего кошелька, и кошелёк умеет отправлять со скрытого баланса',
  'What is hidden: the chain does not show that the two swaps belong together. What is not: each swap by itself, its amount and addresses. Close amounts, a short pause or a known receiver can give the link away. NEAR Intents holds the coins for the minutes of each swap; during the pause nobody but you does.':
    'Скрыто: в блокчейне не видно, что эти два обмена связаны. Не скрыто: каждый обмен по отдельности, его сумма и адреса. Связь могут выдать близкие суммы, короткая пауза и известный получатель. На минуты каждого обмена монеты находятся у NEAR Intents, а во время паузы — только у вас.',
  'Private through Zcash: step 1 of 2 is under way': 'Приватно через Zcash: идёт шаг 1 из 2',
  '≈ {amount} ZEC are going to your shielded address {address}.':
    '≈ {amount} ZEC идут на ваш скрытый адрес {address}.',
  'Step 2 of 2: {amount} ZEC into {symbol} on a fresh address':
    'Шаг 2 из 2: {amount} ZEC → {symbol} на новый адрес',
  'The ZEC came {time} ago. Better wait a day at least: swaps close in time are easy to put together.':
    'ZEC пришли {time} назад. Лучше подождать хотя бы день: обмены, близкие по времени, легко связать.',
  'The ZEC came {time} ago. You can also swap them in parts, on different days.':
    'ZEC пришли {time} назад. Можно обменять их и частями, в разные дни.',
  'Step 2': 'Шаг 2',
  'Put away; the ZEC stay in your wallet': 'Убрать; ZEC останутся в вашем кошельке',
  'the list of networks is not loaded': 'список сетей не загрузился',
  'How much ZEC to swap now': 'Сколько ZEC обменять сейчас',
  '{amount} ZEC at most: a little is kept for the network fee. A part hides more than the whole; the rest waits here.':
    'Не больше {amount} ZEC: немного остаётся на комиссию сети. Часть скрывает лучше, чем вся сумма; остаток подождёт здесь.',
  'Fresh {name} address for the {symbol}': 'Новый адрес {name} для {symbol}',
  'The coins of step 1 came from this very address: paying to it would show the link. Take another one.':
    'С этого адреса ушли монеты в шаге 1: выплата на него покажет связь. Возьмите другой.',
  'CoinMan knows this address as yours: it has been used, so it can lead to you. A new, empty address is better.':
    'CoinMan знает этот адрес как ваш: им уже пользовались, он может привести к вам. Лучше новый, пустой адрес.',
  'A new one, with no history. Funds sent to a wrong address cannot be recovered.':
    'Новый, без истории. Монеты, отправленные на неверный адрес, вернуть нельзя.',
  'Shielded Zcash address for a refund': 'Скрытый адрес Zcash для возврата',
  'Your ZEC return here if the swap fails. Better another u1 address than in step 1: by the same one NEAR Intents can tell that both swaps are yours.':
    'Сюда вернутся ZEC, если обмен не пройдёт. Лучше другой адрес u1, чем в шаге 1: по тому же NEAR Intents поймёт, что оба обмена ваши.',
  'Use the same one': 'Взять тот же',
  'The same as in step 1: the chain shows nothing, but NEAR Intents will see the link.':
    'Тот же, что в шаге 1: в блокчейне ничего не видно, но NEAR Intents увидит связь.',
  'loss of this step {loss}%': 'потеря этого шага {loss}%',
  'Asking for the price…': 'Запрашиваю цену…',
  'Only {time} since step 1. I understand that this makes the link easy to guess':
    'После шага 1 прошло только {time}. Понимаю, что так связь легко угадать',
  'I understand that this address can lead to me': 'Понимаю, что этот адрес может привести ко мне',
  'Continue': 'Продолжить',
  'Send from the shielded balance of your wallet, not from a transparent (t1) address. The deposit address itself is an open one: a warning of the wallet about that is normal.':
    'Отправляйте со скрытого баланса кошелька, а не с открытого адреса (t1). Сам адрес депозита открытый: предупреждение кошелька об этом — это нормально.',
  'This is an open (transparent) address: everybody sees what is on it. Take the one that starts with u1.':
    'Это открытый (прозрачный) адрес: всем видно, что на нём лежит. Нужен тот, что начинается с u1.',
  'Addresses that start with zs1 are out of use: take the one that starts with u1.':
    'Адреса zs1 больше не используются: возьмите тот, что начинается с u1.',
  'This u1 address has no shielded part: the coins would be seen by everybody. Take another one in your wallet.':
    'В этом адресе u1 нет скрытой части: монеты были бы видны всем. Возьмите в кошельке другой.',
  'Not a shielded Zcash address, or there is a typo in it.':
    'Это не скрытый адрес Zcash, или в нём опечатка.',
  'does not pay to shielded Zcash addresses': 'не платит на скрытые адреса Zcash',
  'Through Zcash, no key needed: your coins become ZEC on your own shielded address, then, a day or more later, the wanted coin on a fresh address. The same coin can be on both sides.':
    'Через Zcash, ключ не нужен: ваши монеты превращаются в ZEC на вашем скрытом адресе, а через день или позже — в нужную монету на новом адресе. Можно выбрать одну и ту же монету с обеих сторон.',
  // TON: STON.fi (Omniston), swap.coffee, DeDust; Relay's key
  'used for TON routes only': 'используется только для маршрутов с TON',
  'swaps within TON only': 'только обмены внутри TON',
  // SunSwap (Tron)
  'swaps within Tron only': 'только обмены внутри Tron',
  // Haystack (Algorand)
  'swaps within Algorand only': 'только обмены внутри Algorand',
  '0.10%, read from each quote; within Algorand only — swap here through OneKey':
    '0,10%, по каждой котировке; только внутри Algorand — обмен здесь через OneKey',
  'of the router, already taken off; the pool fees are in the price too':
    'роутера, уже вычтена; комиссии пулов тоже в цене',
  'this route needs the account to join an application first': 'для этого маршрута счёт должен сначала подключиться к приложению',
  'the Algorand node does not answer now ({status})': 'узел Algorand сейчас не отвечает ({status})',
  'The router asks for something else than the swap ({what}). Nothing is signed.':
    'Роутер просит не то, что нужно для обмена ({what}). Ничего не подписано.',
  'this Algorand account is signed by another key: OneKey cannot sign for it here':
    'этот счёт Algorand подписывается другим ключом: здесь OneKey за него не подпишет',
  'the Algorand network did not take the transaction: {reason}': 'сеть Algorand не приняла транзакцию: {reason}',
  'reload the CoinMan tab in OneKey first: signing Algorand needs its new version':
    'сначала обновите вкладку CoinMan в OneKey: для подписи Algorand нужна её новая версия',
  'get the Algorand address from OneKey first (the link under the address field)':
    'сначала получите адрес Algorand из OneKey (ссылка под полем адреса)',
  'the Algorand address above is not your OneKey account': 'адрес Algorand выше — не ваш счёт OneKey',
  "Haystack Router's application": 'приложение Haystack Router',
  '{symbol} is new to this account: it is added in the same signature, and 0.1 ALGO stays locked for it':
    '{symbol} для этого счёта новый: он добавится вместе с обменом, и за него останутся закреплены 0,1 ALGO',
  'Sent. Waiting for the Algorand network… You can close this window; the history follows it.':
    'Отправлено. Жду сеть Algorand… Окно можно закрыть, история проследит сама.',
  'none (pool fees are in the price); within Tron only — swap here through OneKey':
    'нет (комиссии пулов уже в цене); только внутри Tron — обмен здесь через OneKey',
  'none of its own; the pool fee is in the price': 'своей нет; комиссия пула уже в цене',
  'the Tron node does not answer now ({status})': 'узел Tron сейчас не отвечает ({status})',
  'cannot read the permissions of the token: {error}': 'не удалось прочитать разрешения токена: {error}',
  'the permission for the token does not go through: {error}': 'разрешение для токена не проходит: {error}',
  'the Tron network has not confirmed the permission in time. Try again.':
    'Сеть Tron не подтвердила разрешение вовремя. Попробуйте ещё раз.',
  'OneKey signed another transaction than asked. Nothing was sent.':
    'OneKey подписал не ту транзакцию, что запрошена. Ничего не отправлено.',
  'OneKey returned no signature. Nothing was sent.': 'OneKey не вернул подпись. Ничего не отправлено.',
  'the Tron network did not take the transaction: {reason}': 'сеть Tron не приняла транзакцию: {reason}',
  'reload the CoinMan tab in OneKey first: signing Tron needs its new version':
    'сначала обновите вкладку CoinMan в OneKey: для подписи Tron нужна её новая версия',
  'get the Tron address from OneKey first (the link under the address field)':
    'сначала получите адрес Tron из OneKey (ссылка под полем адреса)',
  'the Tron address above is not your OneKey account': 'адрес Tron выше — не ваш счёт OneKey',
  'Clear the old permission for {symbol}': 'Сбросить старое разрешение для {symbol}',
  'Allow Permit2 to take exactly {amount} {symbol}': 'Разрешить Permit2 взять ровно {amount} {symbol}',
  'Allow the SunSwap router to take exactly {amount} {symbol}, for 30 minutes':
    'Разрешить роутеру SunSwap взять ровно {amount} {symbol}, на 30 минут',
  'Swap {amount} {symbol}': 'Обменять {amount} {symbol}',
  "SUN.io's router and its Permit2": 'роутер SUN.io и его Permit2',
  "SUN.io's router": 'роутер SUN.io',
  'about {amount} TRX': 'около {amount} TRX',
  'with the energy and bandwidth of the account counted; you have {amount} TRX': 'с учётом энергии и пропускной способности счёта; у вас {amount} TRX',
  '{count} signatures in OneKey, one after another:': 'Подписей в OneKey: {count}, одна за другой:',
  'Not enough TRX for the network fee: about {amount} TRX is needed.':
    'Не хватает TRX на комиссию сети: нужно около {amount} TRX.',
  'the time for this transaction has passed': 'время этой транзакции вышло',
  'The swap is simulated after the permissions, right before its own signature; if it would fail or give less, it is not sent.':
    'Сам обмен проверяется симуляцией после разрешений, прямо перед его подписью; если он не пройдёт или даст меньше, он не отправится.',
  'The permissions are there, but the price has moved: check the new amount and confirm.':
    'Разрешения выданы, но цена изменилась: проверьте новую сумму и подтвердите.',
  'Step {step} of {count}.': 'Шаг {step} из {count}.',
  'Waiting for the Tron network to confirm the permission…': 'Жду, пока сеть Tron подтвердит разрешение…',
  'Sent. Waiting for the Tron network… You can close this window; the history follows it.':
    'Отправлено. Жду сеть Tron… Окно можно закрыть, история проследит сама.',
  'Cancelled in OneKey. The swap was not sent.': 'Отменено в OneKey. Обмен не отправлен.',
  'OneKey did not answer in 5 minutes. The swap was not sent.': 'OneKey не ответил за 5 минут. Обмен не отправлен.',
  'Omniston, filled by a resolver': 'Omniston, исполняет резолвер',
  'Omniston fee': 'комиссия Omniston',
  'none within TON; 0.1% between TON and other networks — site':
    'нет внутри TON; 0,1% между TON и другими сетями — на сайте',
  'none (pool fees are in the price); within TON only — swap here through OneKey':
    'нет (комиссии пулов уже в цене); только внутри TON — обмен здесь через OneKey',
  'the amount is over its current limit': 'сумма больше его текущего лимита',
  'Relay API key': 'API-ключ Relay',
  'Built in, shared by all users; your own from dashboard.relay.link has its own limit':
    'Уже встроен, один на всех; у своего с dashboard.relay.link отдельный лимит',
  'the built-in Relay key no longer works: add your own free key in Best Rate settings (gear)':
    'встроенный ключ Relay больше не работает: добавьте свой бесплатный в настройках Best Rate (шестерёнка)',
  'Relay has switched this network off for now': 'Relay временно отключил эту сеть',
  'failed; Relay tries again or refunds': 'не прошло; Relay попробует ещё раз или вернёт деньги',
  'Relay limits quotes by the built-in key, shared by all users: wait a minute, or add your own free key in Best Rate settings (gear)':
    'У встроенного ключа Relay общий на всех лимит, сейчас он исчерпан: подождите минуту или добавьте свой бесплатный ключ в настройках Best Rate (шестерёнка)',
  'Relay did not accept the API key: check it in Best Rate settings (gear)':
    'Relay не принял API-ключ: проверьте его в настройках Best Rate (шестерёнка)',
  // Swaps from TON signed in OneKey
  '{service} refunded the deposit to your account.': '{service} вернул депозит на ваш счёт.',
  'OneKey did not answer in 5 minutes. If you confirmed it there, check the account in OneKey before trying again.':
    'OneKey не ответил за 5 минут. Если вы подтвердили обмен в нём, сначала проверьте счёт в OneKey, а потом пробуйте снова.',
  'sends; refunds come here too': 'отправляет; сюда же придёт возврат',
  'The dry run could not be made ({error}), and without it this route is not signed here. Try again in a minute.':
    'Пробный прогон не удался ({error}), а без него этот маршрут здесь не подписывается. Попробуйте через минуту.',
  'The dry run could not be made ({error}); the contract and the amount were checked.':
    'Пробный прогон не удался ({error}); контракт и сумма проверены.',
  'Dry run from your account: the deposit goes through.':
    'Пробный прогон с вашего счёта: депозит проходит.',
  'Gas about {amount} GRAM.': 'Газ около {amount} GRAM.',
  'Sent. Waiting for {service} to pay out… You can close this window; the history follows it.':
    'Отправлено. Ждём выплату от {service}… Окно можно закрыть, за обменом проследит история.',
  'Sent. Waiting for TON to finish the swap… You can close this window; the history follows it.':
    'Отправлено. Ждём, пока TON завершит обмен… Окно можно закрыть, за обменом проследит история.',
  'The token did not say which wallet it pays to.':
    'Токен не сообщил, на какой кошелёк он приходит.',
  'The service returned a transaction that cannot be read.':
    'Сервис вернул транзакцию, которую не удалось прочитать.',
  'Relay takes only GRAM from TON': 'Relay принимает из TON только GRAM',
  'Relay asks to deposit to an address that is not its TON contract.':
    'Relay просит отправить депозит на адрес, который не является его контрактом в TON.',
  'The transaction is for another amount.': 'Транзакция на другую сумму.',
  'The route attaches {amount} GRAM for gas, more than is usual. Try another service or a smaller amount.':
    'Маршрут прикладывает {amount} GRAM на газ — больше обычного. Попробуйте другой сервис или меньшую сумму.',
  'Not enough GRAM: the swap attaches {needed} for the contracts (most of the gas comes back), the wallet holds {held}.':
    'Не хватает GRAM: обмен прикладывает {needed} для контрактов (большая часть газа возвращается), в кошельке {held}.',
  'The transaction would spend a token that is not being sold.':
    'Транзакция потратила бы токен, который вы не продаёте.',
  'the wallet cannot send it — not enough GRAM for the amount and gas':
    'кошелёк не может её отправить — не хватает GRAM на сумму и газ',
  'part of the route would not go through': 'часть маршрута не прошла бы',
  'less than the minimum would arrive': 'пришло бы меньше минимума',
  'This TON account has not sent anything yet. Send any small amount from it in OneKey first, then swap here.':
    'С этого счёта TON ещё ничего не отправляли. Сначала отправьте с него в OneKey любую небольшую сумму, потом меняйте здесь.',
  'Relay\'s own contract on TON; the amount is exact': 'контракт самого Relay в TON; сумма точная',
  'chosen by {service}; the dry run below shows what comes back':
    'выбран {service}; что вернётся, показывает пробный прогон ниже',
  'your own {symbol} wallet; it sends exactly the amount':
    'ваш собственный кошелёк {symbol}; он отправит ровно эту сумму',
  'the wallet did not send it': 'кошелёк её не отправил',
  'the swap transaction reverted': 'транзакция обмена отклонена сетью',
  'the swap itself was never sent': 'сам обмен не был отправлен',
  'the swap did not go through; TON contracts send the coins back, less the gas':
    'обмен не прошёл; контракты TON возвращают монеты за вычетом газа',
  'only part of the route went through; the rest comes back to the wallet':
    'прошла только часть маршрута; остальное возвращается в кошелёк',
  'reload the CoinMan tab in OneKey first: signing TON needs its new version':
    'сначала обновите вкладку CoinMan в OneKey: для подписи TON нужна её новая версия',
  'get the TON address from OneKey first (the link under the address field)':
    'сначала получите адрес TON из OneKey (ссылка под полем адреса)',
  'the TON address above is not your OneKey account': 'адрес TON выше — не ваш счёт OneKey',
  'a swap within {chain} is paid to the same account': 'обмен внутри {chain} приходит на тот же счёт',
  "The best route of {service} would not go through in the dry run; this one goes through the pair's own pools, so the amount may be lower than in the list.":
    'Лучший маршрут {service} не прошёл пробный прогон; этот идёт через пулы самой пары, поэтому сумма может быть меньше, чем в списке.',
  'the TON node does not answer now': 'узел TON сейчас не отвечает',
  '{service} does not answer now': '{service} сейчас не отвечает',
  // Tenet (USDT0)
  'moves USDT only': 'переводит только USDT',
  'at most {amount} USDT to {chain} right now': 'сейчас не больше {amount} USDT в {chain}',
  'its pool on {chain} is empty right now': 'его пул в {chain} сейчас пуст',
  "Tether's USDT pools": 'пулы USDT от Tether',
  'Tenet fee': 'комиссия Tenet',
  'LayerZero delivery, {amount} {symbol}': 'доставка LayerZero, {amount} {symbol}',
  '0.03% and the delivery fee; USDT from Ethereum and Arbitrum to TON, Tron, Celo and each other':
    '0,03% и плата за доставку; USDT из Ethereum и Arbitrum в TON, Tron, Celo и друг в друга',
  'Not for exchange deposits: on {chain} they need a memo or tag, and a swap cannot add one. Use a wallet of your own.':
    'Не для депозита на биржу: в {chain} ей нужен memo или тег, а обмен его добавить не может. Указывайте свой кошелёк.',
  "On a service's own site, enter this receiver there too.": 'На сайте сервиса укажите этого получателя ещё раз.',
  // Two swaps in a row; smaller amounts
  'In two steps': 'В два шага',
  'two swaps in a row, both signed here': 'два обмена подряд, оба подписываются здесь',
  'Shows both steps before anything is signed': 'Покажет оба шага до любой подписи',
  'Two steps': 'Два шага',
  "{amount} {symbol} from {chain} to TON through Tether's pools: {received} USDT arrive":
    '{amount} {symbol} из {chain} в TON через пулы Tether: придёт {received} USDT',
  'your {chain} wallet': 'ваш кошелёк {chain}',
  'USDT to {symbol} inside TON with {service}': 'USDT в {symbol} внутри TON через {service}',
  'OneKey': 'OneKey',
  'Total loss': 'Общая потеря',
  'The second step moves the price. In {count} parts of {amount} USDT with pauses it gives up to {total} {symbol} (loss {loss}%), if the price returns between them.':
    'Второй шаг сдвигает цену. Если разбить его на {count} частей по {amount} USDT с паузами, выйдет до {total} {symbol} (потеря {loss}%), если цена успевает вернуться.',
  'Step 1 of 2': 'Шаг 1 из 2',
  'Tenet, signed in your {chain} wallet, about {time}':
    'Tenet, подпись в вашем кошельке {chain}, около {time}',
  'Step 2 of 2': 'Шаг 2 из 2',
  '{service}, signed in OneKey; quoted anew at that moment':
    '{service}, подпись в OneKey; цена будет запрошена заново',
  'or in parts of {amount}': 'или частями по {amount}',
  'receives the USDT and makes the second swap': 'получает USDT и делает второй обмен',
  'Between the steps you hold USDT on TON: you can stop there, and the price of {symbol} can move by the second step.':
    'Между шагами у вас USDT в TON: на этом можно остановиться. Цена {symbol} ко второму шагу может измениться.',
  'Checking your TON account…': 'Проверяю ваш счёт TON…',
  'The TON account could not be checked: {error}.': 'Не удалось проверить счёт TON: {error}.',
  'The second step needs about 2 GRAM on the TON account for gas (most of it comes back); it has {amount}. Get a little GRAM first, for example 20 USDT through Relay.':
    'Для второго шага на счёте TON нужно около 2 GRAM на газ (большая часть вернётся), сейчас там {amount}. Сначала получите немного GRAM, например обменяйте 20 USDT через Relay.',
  'Start with step 1': 'Начать с шага 1',
  'Step 1 of 2 is under way': 'Шаг 1 из 2 выполняется',
  '{amount} USDT are going to {address} on TON; the second step opens when they arrive.':
    '{amount} USDT идут на {address} в TON; второй шаг откроется, когда они придут.',
  'Step 2 of 2: swap USDT into {symbol}': 'Шаг 2 из 2: обменяйте USDT на {symbol}',
  '{amount} USDT are on your TON account {address}.':
    'На вашем счёте TON {address} лежит {amount} USDT.',
  'A part: {amount} USDT': 'Часть: {amount} USDT',
  'All: {amount} USDT': 'Всё: {amount} USDT',
  'Put away; the USDT stay on your account': 'Убрать; USDT останутся на вашем счёте',
  'A smaller amount has a route': 'Для меньшей суммы маршрут есть',
  '{amount} {symbol} through {service}: ≈ {out} {target}, loss {loss}%. The rest in further swaps.':
    '{amount} {symbol} через {service}: ≈ {out} {target}, потеря {loss}%. Остальное — следующими обменами.',
  'Set {amount}': 'Поставить {amount}',
  'the second step pays your OneKey TON account: choose it as the receiver':
    'второй шаг делается с вашего счёта TON в OneKey: получателем должен быть он',
  'No service does this swap in one go at this amount.':
    'Одним обменом такую сумму сейчас не берёт никто.',
  'No service has a route for this pair and amount now.':
    'Сейчас ни у кого нет маршрута для этой пары и суммы.',
  'Looking for the largest amount that has one…': 'Ищу наибольшую сумму, для которой он есть…',
  '{service} may take a smaller amount, but it limits requests now: press Refresh in a minute.':
    '{service}, возможно, возьмёт меньшую сумму, но сейчас ограничивает запросы: нажмите «Обновить» через минуту.',
  'Close this window: the second step is offered above the routes.':
    'Закройте это окно: второй шаг появится над маршрутами.',
};
