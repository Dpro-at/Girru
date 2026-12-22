// The sample company of the phone demo: who works there, their chats, tasks and requests.
// Everything here is made up. Texts are pairs [English, German]; `answers.js` picks one.
(function (root) {
  const agents = [
    { id: 'maya', name: 'Maya', role: 'main', department: 'management', face: 'lead', motion: { engine: 'shapes', character: 'shape-circle' },
      about: ['Plans the week, hands work to the team and asks you before anything important.', 'Plant die Woche, verteilt die Arbeit im Team und fragt dich vor allem Wichtigen.'] },
    { id: 'leo', name: 'Leo', role: 'specialist', department: 'design', face: 'design', motion: { engine: 'stick-figures', character: 'stick-pip' },
      about: ['Designs pages, logos and pictures.', 'Gestaltet Seiten, Logos und Bilder.'] },
    { id: 'sam', name: 'Sam', role: 'specialist', department: 'development', face: 'development', motion: { engine: 'stick-figures', character: 'stick-sam' },
      about: ['Builds and tests the website.', 'Baut und testet die Website.'] },
    { id: 'nora', name: 'Nora', role: 'specialist', department: 'finance', face: 'finance', motion: { engine: 'shapes', character: 'shape-hexagon' },
      about: ['Checks invoices and prepares payments for your approval.', 'Prüft Rechnungen und bereitet Zahlungen für deine Freigabe vor.'] },
    { id: 'finn', name: 'Finn', role: 'specialist', department: 'marketing', face: 'marketing', motion: { engine: 'shapes', character: 'shape-star' },
      about: ['Writes posts and plans campaigns.', 'Schreibt Beiträge und plant Kampagnen.'] },
    { id: 'ava', name: 'Ava', role: 'specialist', department: 'support', face: 'support', motion: { engine: 'shapes', character: 'shape-heart' },
      about: ['Answers customers and collects their feedback.', 'Beantwortet Kundenfragen und sammelt Feedback.'] },
  ];

  // `ago` is in minutes. A message is from the owner ('you') or from an agent (its id).
  const chats = [
    { id: 'demo-chat-launch', agent: 'maya', pinned: true, title: ['Bakery website launch', 'Website-Start der Bäckerei'],
      messages: [
        { ago: 64, from: 'you', text: ['Morning Maya. Where are we with the bakery website?', 'Guten Morgen Maya. Wie weit sind wir mit der Website der Bäckerei?'] },
        { ago: 63, from: 'maya', text: ['Good morning! We are on track for Friday:\n\n| Part | Who | Status |\n|---|---|---|\n| Design | Leo | Ready |\n| Website | Sam | Testing |\n| Launch post | Finn | Draft |\n\nI asked Leo and Sam for a short update.', 'Guten Morgen! Wir sind für Freitag im Plan:\n\n| Teil | Wer | Stand |\n|---|---|---|\n| Design | Leo | Fertig |\n| Website | Sam | Im Test |\n| Beitrag zum Start | Finn | Entwurf |\n\nIch habe Leo und Sam um ein kurzes Update gebeten.'] },
        { ago: 41, from: 'leo', text: ['The new home page is done. I made the opening hours easier to find and used the photos the client sent.', 'Die neue Startseite ist fertig. Die Öffnungszeiten sind jetzt leichter zu finden, und die Fotos des Kunden sind eingebaut.'] },
        { ago: 28, from: 'sam', text: ['It works on phone and computer. One thing is left: the order form still needs a last test. I will finish it today.', 'Auf Handy und Computer läuft alles. Eine Sache fehlt noch: der letzte Test des Bestellformulars. Das mache ich heute fertig.'] },
        { ago: 6, from: 'maya', approval: 'preview', text: ['Thank you both. The client would like to see it. **May I send them the preview link?** It is waiting for your approval.', 'Danke euch beiden. Der Kunde möchte es gerne sehen. **Darf ich den Vorschau-Link schicken?** Die Anfrage wartet auf deine Freigabe.'] },
      ] },
    { id: 'demo-chat-invoice', agent: 'nora', title: ['Invoices this month', 'Rechnungen diesen Monat'],
      messages: [
        { ago: 190, from: 'you', text: ['Nora, are there open invoices?', 'Nora, gibt es offene Rechnungen?'] },
        { ago: 189, from: 'nora', text: ['Two:\n\n- **Photo studio**, €240, due tomorrow\n- **Web hosting**, €18, due next week\n\nBoth match the orders.', 'Zwei:\n\n- **Fotostudio**, 240 €, morgen fällig\n- **Webhosting**, 18 €, nächste Woche fällig\n\nBeide passen zu den Bestellungen.'] },
        { ago: 22, from: 'nora', approval: 'payment', text: ['The photo studio invoice is due tomorrow. I prepared the payment list. **Please approve it or say no.** Nothing is paid without you.', 'Die Rechnung des Fotostudios ist morgen fällig. Ich habe die Zahlungsliste vorbereitet. **Bitte gib sie frei oder lehne ab.** Ohne dich wird nichts bezahlt.'] },
      ] },
    { id: 'demo-chat-post', agent: 'finn', title: ['Launch post', 'Beitrag zum Start'],
      messages: [
        { ago: 320, from: 'you', text: ['Please write a short post for the launch.', 'Bitte schreib einen kurzen Beitrag zum Start.'] },
        { ago: 318, from: 'finn', text: ['Here is a first draft:\n\n> Fresh bread, now one tap away. Our new website is open. Order before 8 pm and pick it up warm in the morning.\n\nShould it sound more playful?', 'Hier ist ein erster Entwurf:\n\n> Frisches Brot, nur einen Klick entfernt. Unsere neue Website ist da. Bis 20 Uhr bestellen und morgens warm abholen.\n\nSoll es etwas lockerer klingen?'] },
      ] },
    { id: 'demo-chat-design', agent: 'leo', title: ['Home page design', 'Design der Startseite'],
      messages: [
        { ago: 420, from: 'you', text: ['Can the opening hours be easier to find?', 'Können die Öffnungszeiten leichter zu finden sein?'] },
        { ago: 417, from: 'leo', text: ['Yes. They now sit right under the title, and today is marked in bold. On the phone they stay visible without scrolling.', 'Ja. Sie stehen jetzt direkt unter dem Titel, und der heutige Tag ist fett. Auf dem Handy sieht man sie ohne Scrollen.'] },
      ] },
    { id: 'demo-chat-form', agent: 'sam', title: ['Order form', 'Bestellformular'],
      messages: [
        { ago: 95, from: 'you', text: ['What is still open on the order form?', 'Was fehlt beim Bestellformular noch?'] },
        { ago: 93, from: 'sam', text: ['Only the confirmation email:\n\n- [x] Order on the phone\n- [x] Order on the computer\n- [ ] Confirmation email\n\nI test it this afternoon.', 'Nur noch die Bestätigungs-E-Mail:\n\n- [x] Bestellen am Handy\n- [x] Bestellen am Computer\n- [ ] Bestätigungs-E-Mail\n\nIch teste sie heute Nachmittag.'] },
      ] },
    { id: 'demo-chat-code', agent: 'sam', project: 'demo-project', title: ['Last order time', 'Letzte Bestellzeit'],
      messages: [
        { ago: 130, from: 'you', text: ['Change the last order time to 8 pm.', 'Ändere die letzte Bestellzeit auf 20 Uhr.'] },
        { ago: 128, from: 'sam', text: ['Done, one line in `order-form.js`:\n\n```js\nexport const lastOrder = \'20:00\';\n```\n\nAll 3 tests pass.', 'Erledigt, eine Zeile in `order-form.js`:\n\n```js\nexport const lastOrder = \'20:00\';\n```\n\nAlle 3 Tests bestehen.'] },
      ] },
    { id: 'demo-chat-support', agent: 'ava', title: ['Customer questions', 'Kundenfragen'],
      messages: [
        { ago: 1500, from: 'you', text: ['What did customers ask this week?', 'Was haben Kunden diese Woche gefragt?'] },
        { ago: 1498, from: 'ava', text: ['Mostly three things:\n\n1. Can I change my order?\n2. Do you have gluten-free bread?\n3. Are you open on holidays?\n\nI suggest a small questions page. Sam can add it after the launch.', 'Vor allem drei Dinge:\n\n1. Kann ich meine Bestellung ändern?\n2. Gibt es glutenfreies Brot?\n3. Habt ihr an Feiertagen offen?\n\nIch schlage eine kleine Fragen-Seite vor. Sam kann sie nach dem Start einbauen.'] },
      ] },
  ];

  const approvals = [
    { key: 'preview', id: '5b1f0c52-7a34-4d19-9c1e-2f60a1d4b701', agent: 'maya', chat: 'demo-chat-launch', ago: 6, tool: 'send_email', category: 'message', card: 'demo-card-preview',
      params: { to: 'client@example.com', subject: ['Your new website: preview', 'Deine neue Website: Vorschau'], text: ['Hello, the preview of your new website is ready. We look forward to your feedback.', 'Hallo, die Vorschau deiner neuen Website ist fertig. Wir freuen uns auf dein Feedback.'] },
      yes: ['Done, the preview is with the client. I will tell you as soon as they answer.', 'Erledigt, die Vorschau ist beim Kunden. Ich melde mich, sobald eine Antwort da ist.'],
      no: ['Understood, I did not send it. Tell me what we should change first.', 'Verstanden, ich habe nichts geschickt. Sag mir, was wir vorher ändern sollen.'] },
    { key: 'payment', id: '8e2d47a9-31c6-4f0b-8d55-6b90c7e3f802', agent: 'nora', chat: 'demo-chat-invoice', ago: 22, tool: 'prepare_payment', category: 'money', card: 'demo-card-invoice',
      params: { payee: ['Photo studio', 'Fotostudio'], amount: '240.00 EUR', reference: ['Invoice 1042', 'Rechnung 1042'] },
      yes: ['Thank you. The payment list is ready and the invoice is marked as approved.', 'Danke. Die Zahlungsliste ist fertig und die Rechnung ist als freigegeben markiert.'],
      no: ['All right, I left the invoice open. I can ask the photo studio for more details.', 'In Ordnung, die Rechnung bleibt offen. Ich kann beim Fotostudio nachfragen.'] },
  ];

  const columns = [['todo', ['To do', 'Zu erledigen']], ['doing', ['In progress', 'In Arbeit']], ['review', ['Review', 'Prüfung']], ['done', ['Done', 'Erledigt']]];
  const cards = [
    { id: 'demo-card-preview', column: 'review', agent: 'maya', department: 'management', priority: 'high', due: 0, chat: 'demo-chat-launch', title: ['Send the website preview to the client', 'Website-Vorschau an den Kunden schicken'], text: ['Waits for your approval.', 'Wartet auf deine Freigabe.'] },
    { id: 'demo-card-form', column: 'doing', agent: 'sam', department: 'development', priority: 'high', due: 0, chat: 'demo-chat-form', title: ['Test the order form', 'Bestellformular testen'], text: ['Check it on phone and computer.', 'Auf Handy und Computer prüfen.'],
      steps: [[true, ['Phone', 'Handy']], [true, ['Computer', 'Computer']], [false, ['Confirmation email', 'Bestätigungs-E-Mail']]] },
    { id: 'demo-card-post', column: 'doing', agent: 'finn', department: 'marketing', priority: 'normal', due: 2, chat: 'demo-chat-post', title: ['Write the launch post', 'Beitrag zum Start schreiben'], text: ['Short and friendly, with one photo.', 'Kurz und freundlich, mit einem Foto.'] },
    { id: 'demo-card-invoice', column: 'review', agent: 'nora', department: 'finance', priority: 'normal', due: 1, chat: 'demo-chat-invoice', title: ['Pay the photo studio invoice', 'Rechnung des Fotostudios bezahlen'], text: ['€240, due tomorrow. Waits for your approval.', '240 €, morgen fällig. Wartet auf deine Freigabe.'] },
    { id: 'demo-card-faq', column: 'todo', agent: 'ava', department: 'support', priority: 'normal', due: 7, chat: 'demo-chat-support', title: ['Write a page with common questions', 'Seite mit häufigen Fragen schreiben'], text: ['Start with the three most asked questions.', 'Mit den drei häufigsten Fragen beginnen.'] },
    { id: 'demo-card-photos', column: 'todo', agent: 'leo', department: 'design', priority: 'low', due: 9, title: ['Choose photos for the spring menu', 'Fotos für die Frühlingskarte auswählen'], text: ['', ''] },
    { id: 'demo-card-home', column: 'done', agent: 'leo', department: 'design', priority: 'high', due: -1, chat: 'demo-chat-design', title: ['Design the new home page', 'Neue Startseite gestalten'], text: ['', ''] },
  ];

  // What an agent answers when the visitor writes. The first pattern that fits wins; `else` says plainly that this is a demo.
  const replies = [
    { on: /\b(hi|hello|hey|hallo|servus|moin|good morning|guten (morgen|tag))\b/i, text: ['Hello! Nice to meet you. This is a demo with sample data, so feel free to try things. Ask me about the **website**, the **invoices** or the **team**.', 'Hallo! Schön, dich kennenzulernen. Das ist eine Demo mit Beispieldaten, probier ruhig alles aus. Frag mich nach der **Website**, den **Rechnungen** oder dem **Team**.'] },
    { on: /invoice|payment|\bpay\b|rechnung|zahl|bezahl/i, text: ['Nora has one invoice waiting for you: the photo studio, €240, due tomorrow. You can approve it or say no under **Approvals**.', 'Nora hat eine Rechnung für dich: das Fotostudio, 240 €, morgen fällig. Unter **Freigaben** kannst du zustimmen oder ablehnen.'] },
    { on: /task|to.?do|today|aufgabe|heute|week|woche/i, text: ['Today:\n\n- [x] Home page design (Leo)\n- [ ] Test the order form (Sam)\n- [ ] Launch post (Finn)\n\nYou see everything on the **Board**.', 'Heute:\n\n- [x] Design der Startseite (Leo)\n- [ ] Bestellformular testen (Sam)\n- [ ] Beitrag zum Start (Finn)\n\nAlles siehst du auf dem **Board**.'] },
    { on: /website|launch|page|design|start|seite|friday|freitag/i, text: ['The website is on track for Friday. The design is ready, and Sam is testing the order form today.', 'Die Website ist für Freitag im Plan. Das Design ist fertig, und Sam testet heute das Bestellformular.'] },
    { on: /team|who|agent|\bwer\b|kolleg/i, text: ['We are six: **Maya** leads, **Leo** designs, **Sam** builds, **Nora** checks the money, **Finn** writes and **Ava** answers customers. On your own computer you choose the team yourself.', 'Wir sind sechs: **Maya** leitet, **Leo** gestaltet, **Sam** baut, **Nora** prüft die Finanzen, **Finn** schreibt und **Ava** beantwortet Kundenfragen. Auf deinem eigenen Computer stellst du das Team selbst zusammen.'] },
    { on: /thank|danke/i, text: ['You are welcome!', 'Gern geschehen!'] },
  ];
  const otherwise = ['This is a demo, so I can only give sample answers here. With Girru on your own computer, your agents really do the work and ask you first when it matters.\n\nTry asking about the **website**, the **invoices** or the **team**.', 'Das ist eine Demo, deshalb gebe ich hier nur Beispielantworten. Mit Girru auf deinem eigenen Computer erledigen deine Agenten die Arbeit wirklich und fragen dich vorher, wenn es wichtig ist.\n\nFrag doch mal nach der **Website**, den **Rechnungen** oder dem **Team**.'];
  const project = ['Bakery website', 'Website der Bäckerei'];
  const onIt = ['I am on it. In this demo nothing really runs. On your own computer I would work now, show you each step and ask before anything important.', 'Ich kümmere mich darum. In dieser Demo läuft nichts wirklich. Auf deinem eigenen Computer würde ich jetzt arbeiten, dir jeden Schritt zeigen und vor allem Wichtigen fragen.'];
  const board = ['Company board', 'Firmen-Board'];

  // The terminal in the demo knows these files and a few commands.
  const files = {
    'README.md': ['# Bakery website\n\nHome page, menu and order form. Opens on Friday.', '# Website der Bäckerei\n\nStartseite, Karte und Bestellformular. Start am Freitag.'],
    'index.html': ['<h1>Fresh bread, every morning</h1>', '<h1>Jeden Morgen frisches Brot</h1>'],
    'order-form.js': ["export const lastOrder = '20:00';", "export const lastOrder = '20:00';"],
  };
  const terminalHello = ['This is a demo terminal with sample files. Type help to see what works here.', 'Das ist ein Demo-Terminal mit Beispieldateien. Mit help siehst du, was hier geht.'];
  const terminalHelp = ['ls         show the files\ncat FILE   read a file\nnpm test   test the website\nteam       who works here\nclear      empty the screen\nexit       close the terminal', 'ls         Dateien anzeigen\ncat DATEI  Datei lesen\nnpm test   Website testen\nteam       wer hier arbeitet\nclear      Bildschirm leeren\nexit       Terminal schließen'];
  const terminalTest = ['\x1b[32m✓\x1b[0m home page opens\n\x1b[32m✓\x1b[0m menu shows prices\n\x1b[32m✓\x1b[0m order form sends\n\n3 passed', '\x1b[32m✓\x1b[0m Startseite öffnet\n\x1b[32m✓\x1b[0m Karte zeigt Preise\n\x1b[32m✓\x1b[0m Bestellformular sendet\n\n3 bestanden'];
  const terminalOther = ['Not in the demo. With your own computer paired, this is its real terminal. Type help.', 'Nicht in der Demo. Mit deinem gekoppelten Computer ist das sein echtes Terminal. Tippe help.'];

  const story = { files, terminalHello, terminalHelp, terminalTest, terminalOther, agents, chats, approvals, columns, cards, replies, otherwise, onIt, project, board };
  if (typeof module === 'object' && module.exports) module.exports = story; else root.girruDemoStory = story;
})(typeof globalThis === 'undefined' ? this : globalThis);
