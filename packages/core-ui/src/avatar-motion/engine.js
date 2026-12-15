// @ts-nocheck
/*
 * Girru 2D motion engine (AVATAR-2D-MOTION-01). Trusted app code: it draws the Shapes, Stick Figures and ASCII Souls
 * characters and moves the painted Rin and Maple rigs. Store avatars only name an engine and a character and bring
 * pictures; no Store file is ever run. One player = one createMotionEngine(); every player has its own state.
 * The body below keeps the approved demo's drawing and motion code as it is (timing and look), wrapped so that
 * many players can share one window. Generated once from the approved demo; edit here from now on.
 */
const MARKUP = "\n<header><div class=\"brand\"><svg width=\"30\" height=\"30\" viewBox=\"0 0 40 40\"><path fill=\"#a589c1\" d=\"M20 0L40 20 20 40 0 20Z\"/><path fill=\"#ff9518\" d=\"M0 20L10 10 20 20 10 30Z\"/><path fill=\"#702998\" d=\"M20 20L30 10 40 20 30 30Z\"/><path fill=\"#fff\" d=\"M15.5 20L20 15.5 24.5 20 20 24.5Z\"/></svg><b>Girru</b><span>Avatar sets</span></div><small>Interactive preview</small></header>\n<div class=\"row top\" id=\"preview\"><section class=\"switcher\" aria-label=\"Avatar set\"><button id=\"anime\">Anime Crew</button><button id=\"maple\">Fluffy Friends</button><button id=\"souls\">ASCII Souls</button><button id=\"geometry\">Shapes</button><button id=\"people\">Stick Figures</button></section><section><button id=\"nightPlay\" class=\"outline\">Play 15</button><button class=\"outline\" id=\"tour\"></button></section></div>\n<div class=\"work\">\n<div class=\"stage\">\n<div id=\"viewport\" role=\"group\"><canvas id=\"world\"></canvas><svg id=\"scene\" viewBox=\"-270 -210 540 420\" role=\"img\" aria-label=\"Animated blue circle\"><ellipse id=\"shadow\" cy=\"152\" rx=\"83\" ry=\"7\" fill=\"#061432\" opacity=\".14\"/><defs><g id=\"__SPRITE__\"><g id=\"body\"></g><g id=\"face\"><path id=\"eyeL\" fill=\"white\"/><path id=\"eyeR\" fill=\"white\"/><g id=\"blush\" fill=\"#ffb5ad\" opacity=\"0\"><ellipse cx=\"-46\" cy=\"21\" rx=\"13\" ry=\"7\"/><ellipse cx=\"46\" cy=\"21\" rx=\"13\" ry=\"7\"/></g><ellipse id=\"mouth\" rx=\"0\" ry=\"0\" cy=\"49\" fill=\"#121831\"/></g></g></defs><g id=\"scenery\"></g><g id=\"actor\"></g><g id=\"accents\" fill=\"none\" stroke-linecap=\"round\" stroke-width=\"5\"></g></svg>\n</div><div class=\"row\"><div class=\"tag\" id=\"tag\" aria-live=\"polite\"></div><section><button id=\"pause\" aria-label=\"Pause motion\"></button></section></div>\n<button class=\"ar\" id=\"prev\" aria-label=\"Previous avatar\"></button><button class=\"ar right\" id=\"next\" aria-label=\"Next avatar\"></button>\n<div class=\"blink\" id=\"hint\">Tap the character to make it jump</div>\n</div>\n<div class=\"framebar\"><section id=\"views\" aria-label=\"Avatar framing\"><button data-view=\"head\">Head</button><button data-view=\"half\">Half</button><button data-view=\"full\">Full</button><button data-view=\"scene\">Scene</button></section>\n<label class=\"slider\"><input id=\"szRange\" type=\"range\" min=\"96\" max=\"320\" aria-label=\"Square size\"><output id=\"sz\">320 px</output></label>\n</div>\n<aside><div class=\"row\"><h2>Expressions & moves</h2><small id=\"count\"></small></div><div id=\"filters\" aria-label=\"Move groups\"></div><select id=\"chapter\" aria-label=\"Jump to collection\"></select><div class=\"states\"></div><button class=\"sound\" id=\"voice\"></button></aside>\n</div>\n<div id=\"gallery\">\n<nav class=\"row library\" aria-label=\"All characters\"><h2>All avatars <small id=\"total\"></small></h2><section><a href=\"#crewGrid\">02 + 04</a><a href=\"#soulsGrid\">ASCII Souls</a><a href=\"#figuresGrid\">Stick Figures</a><a href=\"#shapesGrid\">Shapes</a><a href=\"#preview\" aria-label=\"Back to preview\">\u2191</a></section></nav>\n<div id=\"crewGrid\"><div class=\"row rail\"><h2>Anime Crew &amp; Fluffy Friends <small>2</small></h2></div><div class=\"choices\"><button class=\"choice\" id=\"crewCard\"><b>Rin</b></button><button class=\"choice\" id=\"cowCard\"><b>Maple</b></button></div></div><div id=\"soulsGrid\"><div class=\"row rail\"><h2>ASCII Souls <small>100</small></h2></div><div class=\"choices\" id=\"allSouls\"></div></div><div id=\"figuresGrid\"><div class=\"row rail\"><h2>Stick Figures <small id=\"figureCount\"></small></h2></div><div class=\"choices\" id=\"allFigures\"></div></div>\n<div id=\"shapesGrid\"><div class=\"row rail\"><h2>Shapes <small id=\"shapeCount\"></small></h2><a href=\"#preview\">Back to preview \u2191</a></div><div class=\"choices\" id=\"allShapes\"></div></div>\n</div>\n";
let players = 0;
export function createMotionEngine(host, options = {}) {
 const SPRITE = 'gm-sprite-' + (++players);
 const PIXELS = Math.min(2, Math.max(1, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1)));
 const root = window.document.createElement('div');
 root.className = 'gm-engine';
 root.innerHTML = MARKUP.replace('__SPRITE__', SPRITE);
 host.appendChild(root);
 const document = {
  querySelector: q => root.querySelector(q), querySelectorAll: q => root.querySelectorAll(q),
  createElement: n => window.document.createElement(n), createElementNS: (a, b) => window.document.createElementNS(a, b),
  addEventListener() {}, body: root,
 };
 let voiceLevel = () => 0, speakingNow = () => false, destroyed = false, visible = true, timer = 0, raf = 0;
 const requestAnimationFrame = cb => {
  if (destroyed) return;
  if (!visible || window.document.hidden) { timer = setTimeout(() => { raf = window.requestAnimationFrame(now => { playing = speakingNow(); cb(now); }); }, 400); return; }
  raf = window.requestAnimationFrame(now => { playing = speakingNow(); cb(now); });
 };

const $=q=>document.querySelector(q),PI=Math.PI,{sin,cos,abs,exp,min,max}=Math;
const icons={left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8z',theme:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 2v20A10 10 0 0 0 12 2',audio:'M3 10v4M8 6v12M13 3v18M18 7v10M23 10v4',stop:'M5 5h14v14H5Z'};
function icon(key){return '<svg width="18" height="18" viewBox="0 0 24 24" fill="'+(['stop','play'].includes(key)?'currentColor':'none')+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>'}
const original=[
 ['Circle','#0053fd','<circle r="117"/>',0,-9,1],
 ['Triangle','#ff8011','<path d="M-19 -109Q0 -143 19 -109L133 88Q151 121 114 121H-114Q-151 121 -133 88Z"/>',0,29,.92],
 ['Cube','#26c888','<path d="M0-120L110-65V65L0 120L-110 65V-65Z"/><path fill="#00a887" d="M-110-65L-12-9V114L-110 65Z"/><path fill="#68f3c3" d="M0-120L110-65L-12-9L-110-65Z"/>',49,24,.74,-12],
 ['Diamond','#8341f7','<rect x="-92" y="-92" width="184" height="184" rx="24" transform="rotate(45)"/>',0,-4,.95],
 ['Star','#ff4947','<path d="M-23-104Q0-147 23-104L52-51 108-42Q157-35 121 1L83 38 90 93Q98 139 55 119L0 92 -55 119Q-98 139-90 93L-83 38 -121 1Q-157-35-108-42L-52-51Z"/>',0,-2,.87],
 ['Hexagon','#00bbb9','<path d="M-14-119Q0-127 14-119L96-71Q110-63 110-47V47Q110 63 96 71L14 119Q0 127-14 119L-96 71Q-110 63-110 47V-47Q-110-63-96-71Z"/>',0,-6,1],
 ['Heart','#fa4897','<path d="M0-72C-58-148-156-91-128-7Q-111 48-14 117Q0 128 14 117Q111 48 128-7C156-91 58-148 0-72Z"/>',0,-10,.93],
 ['Capsule','#3532b7','<rect x="-82" y="-123" width="164" height="246" rx="82"/>',0,-7,.95],
 ['Cloud','#3495ef','<path d="M-83 86C-157 86-159-22-96-34C-82-123 33-139 64-57C151-62 174 86 82 86Z"/>',0,9,.93],
 ['Drop','#1870ee','<path d="M-9-132Q0-144 9-132C37-88 105-22 105 27A105 102 0 1 1-105 27C-105-22-37-88-9-132Z"/>',0,24,.94],
 ['Bloom','#eb55ae',Array.from({length:6},(_,i)=>'<circle cy="-73" r="56" transform="rotate('+60*i+')"/>').join('')+'<circle r="77"/>',0,0,.91],
 ['Moon','#6944c9','<path d="M65-99C-75-168-189 20-67 105Q29 164 112 56Q122 38 102 43C-2 74-23-69 63-82Q83-89 65-99Z"/>',-61,4,.72,-8],
 ['Bolt','#ff9b00','<path d="M8-127Q14-136 26-136H92Q111-136 101-118L54-37H106Q128-37 113-17L-19 130Q-41 149-34 119L-14 48H-108Q-128 48-116 29Z"/>',-4,2,.75],
 ['Square','#09b696','<rect x="-110" y="-110" width="220" height="220" rx="43"/>',0,-7,1],
 ['Jelly','#ef6064','<path d="M-114 80V-4A114 114 0 0 1 114-4V80Q114 135 76 107Q57 89 38 107Q0 141-38 107Q-57 89-76 107Q-114 135-114 80Z"/>',0,-9,1],
 ['Sprout','#6db938','<path d="M0-57Q-81-52-77-126Q-7-134 0-57Q13-144 87-131Q81-53 0-57" fill="#418b42"/><ellipse cy="28" rx="114" ry="97"/>',0,21,.96],
 ['Pentagon','#5261ed','<path d="M-14-119Q0-130 14-119L116-43Q128-34 123-18L85 97Q81 110 64 110H-64Q-81 110-85 97L-123-18Q-128-34-116-43Z"/>',0,3,1],
 ['Pyramid','#ef7841','<path d="M-7-119Q0-132 7-119L135 75L-44 124L-134 71Z"/><path fill="#c74a30" d="M0-126L-44 124L-134 71Z"/><path fill="#ffad54" d="M0-126L135 75L-44 124Z"/>',32,33,.79,-12],
 ['Ring','#cb47ca','<path fill-rule="evenodd" d="M0-123A123 123 0 1 1 0 123A123 123 0 1 1 0-123M0-7A43 43 0 1 1 0 79A43 43 0 1 1 0-7"/>',0,-64,.79],
 ['Dome','#009ec3','<path d="M-136 63A136 136 0 0 1 136 63Q136 81 118 81H-118Q-136 81-136 63Z"/>',0,7,.95],
 ['Sun','#ff9820',Array.from({length:10},(_,i)=>'<path transform="rotate('+36*i+')" d="M-16-107L-6-134Q0-146 6-134L16-107Q17-101 10-101H-10Q-17-101-16-107"/>').join('')+'<circle r="91"/>',0,-5,.93],
 ['Flame','#ff572c','<path d="M-23-139C4-66-123-55-104 49C-85 157 85 155 108 49Q123-12 77-68Q80-24 47-20Q65-89-23-139Z"/><path fill="#ff9b27" d="M-70 101Q-33 113-20 75Q3 129 75 94Q12 155-70 101"/>',-2,26,.86],
 ['Leaf','#23ad6b','<path d="M-91 89Q-177-93 111-120Q143 151-91 89"/><path d="M-113 116L-52 57" fill="none" stroke="#168452" stroke-width="15" stroke-linecap="round"/>',4,-4,.93,-12],
 ['Frost','#3198da',Array.from({length:6},(_,i)=>'<path transform="rotate('+60*i+')" d="M0-50V-131M-30-110L0-85L30-110" fill="none" stroke="#3198da" stroke-width="19" stroke-linecap="round"/>').join('')+'<circle r="77"/>',0,-4,.82],
 ['Magnet','#f1465c','<path d="M-115 70V-1A115 115 0 0 1 115-1V70H38V-1A38 38 0 0 0-38-1V70Z"/><path fill="#8296ba" d="M-115 70H-38V111H-115ZM38 70H115V111H38Z"/>',0,-77,.68],
 ['Bubble','#338bf3','<circle r="118"/><path d="M-87-39Q-75-73-39-87M70 66L77 57" stroke="#a8e8ff" stroke-width="14" stroke-linecap="round" fill="none"/>',2,1,.95],
 ['Puzzle','#7954ed','<path d="M-97-96H-30C-71-162 71-162 30-96H96V-30C159-72 159 72 96 30V96H32C63 28-63 28-32 96H-97V31C-36 62-36-62-97-31Z"/>',7,-18,.83],
 ['Hourglass','#b656cb','<path d="M-98-116H98Q98-41 42-9Q29 0 42 9Q98 41 98 116H-98Q-98 41-42 9Q-29 0-42-9Q-98-41-98-116"/><path d="M-101-116H101M-101 116H101" stroke="#74359d" stroke-linecap="round" stroke-width="20"/><path fill="#ffc771" d="M-68 100Q0 21 68 100Z"/>',0,-64,.75],
 ['Ghost','#8375ef','<path d="M-102 102V-18A102 102 0 1 1 102-18V100Q102 126 80 112L47 85L15 114Q0 127-15 114L-47 85L-80 112Q-102 128-102 102"/>',0,-21,.97],
 ['Alien','#00af93','<path stroke="#00af93" stroke-width="12" d="M-45-49L-74-111M45-49L74-111"/><circle cx="-74" cy="-111" r="18"/><circle cx="74" cy="-111" r="18"/><path d="M-125 9C-125-109 125-109 125 9C125 61 39 116 0 116S-125 61-125 9"/>',0,9,1],
 ['Slime','#78b825','<path d="M-128 55C-79 32-119-85-26-96C106-114 66 23 126 53Q161 94 95 97H-92Q-156 94-128 55"/><ellipse cx="-47" cy="-58" rx="19" ry="9" fill="#c6ef81" transform="rotate(-27 -47 -58)"/>',-5,11,.95],
 ['Meteor','#eb4659','<path fill="#ff8a24" d="M-109-29L50-126Q72-139 64-112L52-81L122-130Q147-141 135-112L76 35Z"/><path fill="#ffbf3e" d="M-40-28L116-90L42 52Z"/><circle cx="-29" cy="28" r="97"/>',-29,23,.91],
 ['Whale','#1474ea','<path d="M37 18Q82 33 91-25Q52-58 72-102Q102-92 111-65Q123-88 146-89Q151-44 118-24Q119 103-24 103C-186 103-146-86-52-86Q30-86 37 18Z"/><path fill="#69cffa" d="M-108 70Q-17 102 89 46Q22 139-90 88Z"/>',-49,1,.85],
 ['Cat','#904ce9','<path d="M-106-14L-109-107Q-109-132-88-118L-33-79Q0-87 33-79L88-118Q109-132 109-107L106-14C149 144-149 144-106-14"/><path fill="#c59bff" d="M-92-95L-90-48L-56-69ZM92-95L90-48L56-69Z"/>',0,8,1],
 ['Bunny','#ee67a9','<ellipse cx="-43" cy="-69" rx="30" ry="76" transform="rotate(-9 -43 -69)"/><ellipse cx="43" cy="-69" rx="30" ry="76" transform="rotate(9 43 -69)"/><ellipse cy="36" rx="103" ry="89"/>',0,32,.94],
 ['Bear','#b87040','<circle cx="-80" cy="-71" r="44"/><circle cx="80" cy="-71" r="44"/><g fill="#804427"><circle cx="-80" cy="-71" r="25"/><circle cx="80" cy="-71" r="25"/></g><ellipse cy="9" rx="111" ry="104"/>',0,5,1],
 ['Octopus','#fa5479',[-1,1].map(d=>'<g transform="scale('+d+' 1)" fill="none" stroke="#fa5479" stroke-linecap="round" stroke-width="31"><path class="curl" d="M66 21Q99 106 125 48"/><path class="arm" d="M45 31Q56 99 83 99"/><path class="tip" d="M17 37Q8 93 29 112"/></g>').join('')+'<ellipse cy="-20" rx="96" ry="99"/><g fill="#ff9bad"><circle cx="-51" cy="-77" r="9"/><circle cx="-30" cy="-91" r="5"/></g>',0,-19,.98],
 ['Owl','#5749be','<path d="M-102-114L-44-87Q0-99 44-87L102-114V19C102 153-102 153-102 19Z"/><path fill="#8074ed" d="M-101-12Q-44 7-64 97Q-108 67-101-12M101-12Q44 7 64 97Q108 67 101-12"/>',0,-11,.97],
 ['Mushroom','#e74e55','<rect x="-60" y="-10" width="120" height="131" rx="43" fill="#ffb772"/><path d="M-130 1C-96-151 96-151 130 1Q137 30 103 30H-103Q-137 30-130 1"/><g fill="#ffd7c7"><circle cx="-84" cy="-14" r="15"/><circle cx="77" cy="-32" r="17"/><circle cx="-39" cy="-78" r="10"/></g>',0,-28,.83],
 ['Cactus','#0bad7d','<path d="M-37 47Q-126 47-126-38V-46A21 21 0 0 1-84-46V-32Q-84 6-37 6M36 17Q128 17 128-72A21 21 0 0 0 86-72Q86-22 36-25"/><rect x="-59" y="-114" width="118" height="243" rx="55"/><circle cx="-30" cy="-110" r="22" fill="#ff6497"/>',0,-5,.87],
 ['Acorn','#c67a38','<path d="M-91-34Q-98 91 0 126Q98 91 91-34"/><path d="M0-85Q4-116 26-125" stroke="#794127" stroke-width="20" stroke-linecap="round" fill="none"/><path fill="#8d4b28" d="M-111-44C-103-122 103-122 111-44Q113-24 91-24H-91Q-113-24-111-44"/>',0,23,.9],
 ['Cherry','#da295c','<path d="M-8-27Q-7-105 50-131" fill="none" stroke="#297550" stroke-width="13" stroke-linecap="round"/><path fill="#32b877" d="M17-96Q-71-71-94-131Q-17-153 17-96"/><circle cy="26" r="99"/>',0,24,.98],
 ['Pear','#86b921','<path d="M0-79Q-5-117 21-137" stroke="#7b562a" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M-58-53C-49-119 49-119 58-53C68 4 110-2 110 49C110 158-110 158-110 49C-110-2-68 4-58-53Z"/>',0,24,.94],
 ['Peach','#ff794e','<path fill="#239960" d="M0-63Q-8-132 87-129Q69-64 0-63"/><path d="M0-69C-120-120-196 60-10 118Q0 122 10 118C196 60 120-120 0-69"/><path d="M0-69Q34-58 27-27Q21-54 0-69" fill="#de4a38"/>',0,17,.92],
 ['Rocket','#4567ec','<path fill="#f96742" d="M-53 5Q-122 41-109 117L-47 83H47L109 117Q122 41 53 5M-26 72L0 142L26 72"/><path d="M-63 87Q-92-52 0-135Q92-52 63 87Z"/><path fill="#89baff" d="M-43-80Q-24-114 0-135Q24-114 43-80Z"/>',0,11,.86],
 ['Planet','#7945e4','<ellipse rx="139" ry="34" transform="rotate(-18)" fill="none" stroke="#f4a143" stroke-width="16"/><circle r="102"/><path d="M-139 0A139 34 0 0 0 139 0" transform="translate(0 23) rotate(-18)" fill="none" stroke="#ffbf51" stroke-width="14" stroke-linecap="round"/>',-7,-23,.86],
 ['Bell','#ef940f','<circle cy="-101" r="24"/><circle cy="93" r="29" fill="#c97016"/><path d="M-90-9C-90-130 90-130 90-9Q90 35 118 63Q137 87 101 87H-101Q-137 87-118 63Q-90 35-90-9"/>',0,1,.94],
 ['Kite','#138aca','<path d="M0 67Q-11 110 49 111T106 137" stroke="#f78130" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M0-127L114-37L0 101L-114-37Z"/><path fill="#45cbdc" d="M0-127L-114-37L-44-54ZM114-37L0 101L37-14Z"/>',0,-24,.87],
 ['Crown','#f2a411','<path d="M-99 89L-133-84L-65-33L0-116L65-33L133-84L99 89Z"/><rect x="-104" y="71" width="208" height="30" rx="13" fill="#e17b14"/>',0,14,.91],
 ['Gem','#008db0','<path d="M-129-29L-71-99H71L129-29L0 124Z"/><path fill="#20c8cf" d="M-129-29L-71-99H71L129-29L60-50H-60Z"/><path fill="#036aa2" d="M-129-29L-60-50L0 124ZM129-29L60-50L0 124Z"/>',0,-14,.78]
];
// The graphics share a 300-unit view box. Each expression uses the same face anchor.
{
const add=(n,c,art,x=0,y=0,s=.9)=>original.push([n,c,art,x,y,s]);
const fill=c=>c?' fill="'+c+'"':'',path=(d,c)=>'<path d="'+d+'"'+fill(c)+'/>';
const e=(x,y,r,h=r,c)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+r+'" ry="'+h+'"'+fill(c)+'/>';
const box=(x,y,w,h,r,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'"'+fill(c)+'/>';
const rot=(ang,art)=>'<g transform="rotate('+ang+')">'+art+'</g>';
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const pair=fn=>[-1,1].map(fn).join('');
const stem=(d,c,w)=>'<path d="'+d+'" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" fill="none"/>';
const leaf=(x,y,ang,c)=>'<g transform="translate('+x+' '+y+') rotate('+ang+')">'+path('M0 0Q-8-58 58-48Q53 5 0 0',c)+'</g>';
const green='#15966f',lime='#86c94b',pink='#ff5981',blue='#2660ed',navy='#253573',mint='#16bfab',orange='#ff8336',gold='#ffb123',violet='#8455ed',red='#f04653',cream='#ffdb96';
add('Spark',violet,path('M-16-125Q0-157 16-125Q30-36 125-16Q155 0 125 16Q30 36 16 125Q0 157-16 125Q-30 36-125 16Q-155 0-125-16Q-30-36-16-125'),0,0,.81);
add('Clover',green,repeat(4,i=>rot(90*i,e(0,-63,68)))+e(0,0,66));
add('Arch','#fe6852',path('M-115 100V-10A115 115 0 0 1 115-10V100Q115 120 95 120H60Q44 120 44 100V43A44 44 0 0 0-44 43V100Q-44 120-60 120H-95Q-115 120-115 100'),0,-64,.79);
add('Cog','#3872d7',repeat(8,i=>rot(45*i,box(-25,-132,50,59,11)))+e(0,0,101));
add('Plus',pink,box(-51,-130,102,260,26)+box(-130,-51,260,102,26),0,-5,.82);
add('Pebble','#6a57d9',path('M-90-90C17-161 156-54 121 28S-28 151-101 89Q-168 19-90-90Z'));
add('Prism','#1673da',path('M-125-49L-39-114L125-57V65L42 116L-125 62Z')+path('M-125-49L-39-114L125-57L42 0Z','#58cfe9')+path('M42 0L125-57V65L42 116Z','#1545a4'),-39,27,.77);
add('Twist',mint,rot(45,box(-48,-138,96,276,40))+rot(-45,box(-48,-138,96,276,40)),0,0,.8);
add('Ripple','#4673f5',repeat(3,i=>box(-128+i*84,-84-(i===1?46:0),88,168+(i===1?92:0),44)));
add('Fan',orange,repeat(5,i=>rot(i*72,e(23,-64,51,75)))+e(0,0,72),0,1,.85);
add('Fish','#089fc2',path('M41 0L120-78Q141-89 139-57V57Q141 89 120 78Z')+path('M-63-62Q-28-145 39-66Z',blue)+e(-24,0,109,82),-34,0,.91);
add('Turtle','#14ab83',pair(d=>e(84*d,-50,37,29)+e(74*d,70,37,27))+e(0,14,103,103,'#097c6c')+e(0,-48,85,78)+path('M-65 41L0 67L65 41L53 78L0 101L-53 78Z',lime),0,-48,.84);
add('Ray','#6d50de',stem('M0 47Q-25 133 65 134','#5033aa',12)+path('M-137-17Q-39-48-36-99L-19-74H19L36-99Q39-48 137-17Q147-8 131 1L41 69Q0 101-41 69L-131 1Q-147-8-137-17'),0,-5,.82);
add('Shell','#ef5483',repeat(7,i=>rot((i-3)*22,e(0,-59,36,74)))+e(0,0,92)+box(-61,65,122,35,16,'#c33270'),0,-17,.9);
add('Squid','#ae56dd',repeat(4,i=>box(-74+i*38,36,34,75+i%2*20,16))+path('M-93 54Q-99-42-13-129Q0-142 13-129Q99-42 93 54Z'),0,-5,.82);
add('Seal','#5077a9',pair(d=>e(d*96,70,44,23))+e(0,5,103,116)+e(0,77,65,43,'#a9d8fa'),0,-23,.95);
add('Coral','#fa6655',pair(d=>stem('M0 49Q'+d*102+' 62 '+d*102+' -51','#fa6655',43)+box(54*d-19,-100,38,100,19))+box(-64,-60,128,180,30),0,26,.88);
add('Orca','#263763',path('M-113 70Q-146-22-81-59Q-65-131 6-135L-3-85Q105-79 111 22L144 68L91 61Q7 148-113 70')+path('M-105 70Q0 154 94 52Q-9 85-105 70','#84bdf2'),0,-6,.94);
add('Puffer',gold,repeat(12,i=>rot(30*i,path('M-16-92L0-133L16-92Z')))+e(0,0,107)+pair(d=>e(d*76,22,10,10,orange)));
add('Wave','#0487d1',path('M-135 97Q-123-123 36-108Q113-106 134-38Q40-71 65 12Q76 59 139 71Q97 126-135 97Z'),-15,16,.88);
add('Tulip','#ee446b',stem('M0 16V125',green,15)+leaf(0,117,-9,lime)+path('M0 119Q-73 115-78 59Q-9 57 0 119',green)+path('M-97-101L-46-66L0-127L46-66L97-101V-15C97 98-97 98-97-15Z'),0,-15,.94);
add('Pine',green,box(-22,65,44,73,10,'#925033')+repeat(3,i=>path('M0 '+(-139+i*57)+'l'+(77+i*24)+' 119h-'+(154+i*48)+'Z',[lime,'#20b876',green][i])),0,24,.87);
add('Oak','#5bad38',box(-31,20,62,116,15,'#965438')+e(-61,0,69)+e(61,0,69)+e(0,-52,83)+e(0,3,68),0,-21,.89);
add('Berry','#df3869',repeat(6,i=>rot(i*60,e(0,-63,50)))+e(0,0,76)+leaf(8,-86,5,green),0,7,.85);
add('Apple',red,stem('M0-63L-17-124','#77452b',13)+leaf(4,-81,6,lime)+path('M0-74C-173-137-122 126-40 116Q0 99 40 116C122 126 173-137 0-74'),0,4,.93);
add('Lemon','#f8ae10',rot(-34,e(0,0,120,91)+e(-116,0,21,17)+e(116,0,21,17))+leaf(-26,-74,-61,green));
add('Avocado','#78b832',path('M-64-79C-43-151 43-151 64-79C73-38 118 3 109 52C93 168-93 168-109 52C-118 3-73-38-64-79')+e(0,65,45,43,'#9b5838'),0,-33,.84);
add('Carrot',orange,repeat(3,i=>rot(35*(i-1),box(-16,-139,32,89,16,green)))+path('M-99-42Q-105-87 0-84Q105-87 99-42L19 121Q0 151-19 121Z')+path('M-52 48H-4L-45 60Z','#d45724'),0,-14,.85);
add('Pumpkin','#f47915',stem('M0-80Q-4-113 21-122',green,20)+pair(d=>e(64*d,7,69,87,'#db5b15'))+e(0,6,81,104));
add('Lotus','#ce45c5',pair(d=>rot(d*53,e(0,-44,50,100)))+e(0,-18,65,104)+path('M-123 39Q-12 22 0 106Q-108 106-123 39M123 39Q12 22 0 106Q108 106 123 39',green),0,-15,.86);
add('Toast','#c47838',box(-99,-63,198,181,24)+box(-128,-107,256,98,48)+box(-81,-72,162,171,21,'#efa651'));
add('Cupcake',pink,path('M-91 22H91L67 116H-67Z',violet)+repeat(4,i=>box(-69+i*38,37,22,68,9,'#b388ff'))+box(-109,-54,218,87,40)+e(0,-59,82,57)+e(0,-118,20,20,red),0,-33,.82);
add('Pretzel','#bf6b2b',pair(d=>e(68*d,-36,63,71)+e(79*d,-49,26,29,cream))+box(-99,-45,198,142,58),0,13,.83);
add('Pop','#ff4e83',box(-20,63,40,78,15,cream)+box(-87,-128,174,208,65)+box(-61,-93,17,51,8,'#ffb0ca'),0,-18,.93);
add('Cookie','#c68137',e(0,0,117)+repeat(9,i=>rot(i*40,e(0,-87,9+i%3*3,11,'#673923'))));
add('Tea','#04a290',box(42,-67,96,122,47)+box(84,-42,30,71,14,'#146f74')+path('M-125-78H87V15Q87 98-19 98Q-125 98-125 15Z')+stem('M-49-91q-17-15-3-39M-6-94q-15-16-2-34','#8396ba',10),-20,2,.95);
add('Soda','#e44552',stem('M0-40L14-117L57-134',blue,14)+path('M-91-72H91L69 125H-69Z')+box(-107,-83,214,24,11,navy)+path('M-75 72H75L73 91H-73Z',cream),0,10,.89);
add('Taco',gold,repeat(6,i=>rot(i*27-67,e(0,-94,34,31,green)))+path('M-137 73A137 147 0 0 1 137 73Q137 89 116 89H-116Q-137 89-137 73Z'),0,14,.91);
add('Rice','#334266',path('M-118 58L-45-83Q0-151 45-83L118 58Q148 109 82 109H-82Q-148 109-118 58Z')+box(-52,66,104,43,6,'#158880'),0,12,.85);
add('Candy','#b739ce',pair(d=>rot(d*90,path('M0-61L-58-135H58Z','#ff83c4')))+e(0,0,91,88));
add('Camera','#4159bb',box(-117,-75,234,170,28)+box(-61,-105,100,49,10)+e(0,9,75,75,navy)+e(85,-48,11,11,gold),0,5,.82);
add('Radio','#f76843',stem('M-81-57L59-126',navy,9)+box(-123,-66,246,162,23)+box(-84,53,168,16,7,'#953a33')+pair(d=>e(92*d,-35,11,11,cream)),0,-3,.82);
add('Clock','#138cbd',pair(d=>rot(d*36,box(-44,-140,88,45,22,navy)+box(-12,73,24,61,11,navy)))+e(0,0,104)+repeat(12,i=>rot(30*i,box(-3,-93,6,14,3,'#9ae6ff'))));
add('Bulb','#ffac18',box(-47,51,94,77,16,navy)+e(0,-33,98,100)+box(-58,17,116,66,22)+box(-47,99,94,10,4,'#7584af'),0,-24,.96);
add('Pin','#ef435c',path('M0 139C-22 109-109 47-109-24A109 109 0 1 1 109-24Q109 42 0 139')+e(0,-28,78,78,'#b72356'),0,-29,.83);
add('Chat',blue,box(-124,-96,248,172,54)+path('M-83 45L-95 122L6 55Z'),0,-10,.97);
add('Book',violet,box(-97,-122,194,244,20)+box(-79,82,176,25,11,'#dccfff')+box(-73,-119,10,193,4,'#ae86fa')+path('M47-122V-56L65-69L83-56V-122Z',gold),0,-9,.9);
add('Cloudlet','#875adb',box(-98,-91,196,194,49)+pair(d=>box(103*d-22,-27,44,83,20,'#5344a7'))+stem('M0-88V-122',navy,9)+e(0,-126,17,17,pink),0,7,.98);
add('Lantern','#ef4951',stem('M-43-84Q0-176 43-84',navy,9)+box(-58,-99,116,207,16,navy)+e(0,4,109,88)+box(-18,104,36,34,6,gold),0,0,.93);
add('UFO','#4357cb',e(0,-18,93,91)+e(0,53,140,41,'#24347f')+repeat(5,i=>e(-102+51*i,54,10,8,[mint,gold,pink,gold,mint][i])),0,-39,.8);
}

const modes=['Idle','Listening','Thinking','Talking','Happy','Sad','Surprised','Sleeping','Dance','Wink','Shy','Laugh','Dizzy','Nod','Sneeze','Celebrate','Spin','Split','Hide','Fly','Scared','Angry','Excited','Love','Sing','Orbit','Bow','Shiver','Peek','Zoom','Bubbles','Fireworks'];
const faces=['M8 10v4m8-4v4','M7 9v5m8-6v5m4-8q5 5 1 11','M6 11v3m7-5v3m5-7h.1m3-3h.1','M7 8v3m10-3v3M10 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0','M4 13q3-7 6 0m4 0q3-7 6 0','M5 14l5-3m4 0l5 3','M7 7v6m10-6v6m-5 4v1','M4 12q3 4 6 0m4 0q3 4 6 0','M8 16V6l11-3v11M8 16a3 2 0 1 1-1-2M19 14a3 2 0 1 1-1-2','M4 13l6-2m6-2v5','M3 16l2-2m3-6v4m8-4v4m3 4 2-2','M3 10l5-2m8 0 5 2M8 14q4 8 8 0Z','M11 12a2 2 0 1 0 3 2 5 5 0 1 0-5 4 8 8 0 1 0 2-14','M6 6l6 5 6-5M6 13l6 5 6-5','M3 8l5 3-5 3m18-6-5 3 5 3M10 18h4','M12 2v5m-9 4 5 2m13-2-5 2M7 21l5-5 5 5'];
faces.push('M20 9a9 9 0 1 0 0 7M20 3v6h-6','M3 12l5-5m-5 5 5 5m13-5-5-5m5 5-5 5','M3 17h18M6 13a6 6 0 0 1 12 0','M2 14l20-10-9 17-2-8z','M5 10l3-3m11 3-3-3M8 17q4-6 8 0','M4 8l6 3m10-3-6 3M8 17l4-2 4 2','M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z');
faces.push('M12 20L4 12C-1 5 8 1 12 7C16 1 25 5 20 12Z','M9 16V5l10-2v12M9 16a3 3 0 1 1-3-3M19 15a3 3 0 1 1-3-3','M4 16Q-2 7 12 7T20 16Q10 22 4 16M12 11v2','M4 9q8 11 16 0M12 3v6','M3 5l3 5-3 5 3 5M18 5l3 5-3 5 3 5M10 10v4m4-4v4','M4 19V4m5 7v4m6-4v4','M4 7h8M2 12h6m-4 5h8m3-10 6 5-6 5','M12 14a5 5 0 1 1-10 0 5 5 0 1 1 10 0M20 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0','M12 2v5m0 10v5M2 12h5m10 0h5M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3');
let index=0,mode=0,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,tour=false,t=0,last=0,start=0,swap=-5,jump=-5,px=0,py=0,amp=0,ac,an,bytes,source,playing=false,blinkAt=2.3,eyeTime=-4;
const audio={pause(){},play(){return Promise.resolve()},currentTime:0};
const ink='#141620', outfits=[
 ['Pip','','',''],
 ['June','<path fill="#161823" d="M-51-36Q-90-96-110-33Q-120 12-84 23Q-105 1-81-23Q-68-41-53-16Z"/><circle cx="-56" cy="-38" r="13" fill="#ff6452"/>','<path fill="#191b24" stroke="none" d="M-63-4Q-68-66-7-65Q50-70 63-14Q31-12 11-43Q-9-13-63-4Z"/>','<path d="M-22-12Q-44 12-79 4L-66 16L-73 26Q-36 32-19-2" fill="#ff604d" stroke-width="4"/><rect x="-26" y="-19" width="52" height="15" rx="7" stroke-width="4" fill="#ff604d"/>'],
 ['Otis','','<g fill="none" stroke-width="4"><circle cx="-20" cy="3" r="18"/><circle cx="20" cy="3" r="18"/><path d="M-39 1L-60-7M39 1L60-7M-2 2H2"/></g><path fill="none" stroke-width="6" d="M-17-62q-9-15-22-12M-12-63q3-18 17-20"/>','<path d="M-3-7L-24-16V7L-3-1L22 7V-16Z" fill="#19cba1" stroke-width="4"/><circle cy="-4" r="6" fill="#14aa8e" stroke-width="3"/>'],
 ['Finn','','<g stroke-width="5"><circle cy="-79" r="14" fill="#ffb02d"/><path fill="#ff9220" d="M-59-25C-67-93 54-102 59-25Z"/><path fill="none" stroke="#d76518" stroke-width="3" d="M-31-38Q-31-58-14-70M0-38V-71M31-38Q31-58 14-70"/><rect x="-66" y="-40" width="132" height="25" rx="10" fill="#ffb633"/><rect x="22" y="-32" width="19" height="10" rx="3" fill="white" stroke-width="3"/></g>',''],
 ['Echo','<path d="M-69 1C-78-104 78-104 69 1" stroke-width="12" fill="none"/>','<g stroke-width="5" fill="#7063ff"><rect x="-75" y="-16" width="23" height="50" rx="11"/><rect x="52" y="-16" width="23" height="50" rx="11"/></g><path fill="#242534" stroke="none" d="M-60-10Q-62-64-7-63Q54-67 60-15L32-34L34-21L3-42Q-4-20-42-13L-31-28Z"/>','<path fill="#7864ff" stroke-width="4" d="M-18-15L-3 15L19-15Z"/>']
];
const wardrobe=Array(5).fill(null);
const designs=`Zayd ghutra thobe ffffff 2181be
Salma hijab abaya 293654 d9975a
Omar kufi thobe e8d4af 906539
Lina bob dress f65478 ffc64d
Rashid shemagh thobe ffffff c4393e
Amal hijab abaya 197c79 f0c878
Hadi turban thobe fff3dd ba7044
Maha wrap dress 864bb7 f9c66c
Khalid ghutra bisht 262433 eac26c
Noha hijab coat 8f4a76 ffc0ba
Sami kufi vest ece2c4 267568
Rana braid abaya 502b53 dc927d
Faris shemagh bisht 855433 f2d18a
Dalia wrap abaya 323a79 a5dcff
Aziz turban vest 008783 fdc769
Basil chef apron ffffff 225c87
Cleo bun coat f2faff 10bca2
Max hardhat vest f6b627 ff6b16
Ivy bob apron 419c69 fbd651
Theo beret smock 4981cb f66654
Nina cap overalls 2147ab ffb838
Jules toque jacket 32465c 43debd
Bea bun apron eb718e fff4ca
Ken specs suit 24335a 599bfb
Milo curls coat d6ebf7 315bbb
Rio cap jersey eb4148 ffffff
Sky pony sport 0959f1 a8efed
Leo band jersey f78e24 3c2568
Luz braid sport 7041c3 65ffe1
Ari spiky hoodie 245598 f3ea55
Tia visor jersey 149471 ffffff
Bo curls sport ee5861 222841
Mina bun tutu f495c7 fff4ef
Dax band sport 202638 72d86a
Aya pony jersey fc6572 ffda6a
Nova space space f5f8ff 436aef
Orion visor space 48487d 4eeed4
Sol sunhat overalls 4b8064 ffcc62
Fern braid smock a2be44 395332
Clay ranger vest be7843 414c30
Coral bob sailor 3182d6 ffe86a
Reed sailor sailor f9fafb 27407d
Ash toque coat ec773b 3f334b
Rain hood coat fcca18 1576ab
Gale cap jacket 2391ae dff6fa
Remy beret stripe ffffff 343a5b
Ada specs dress 3d6287 f4b969
Nico quiff suit 314459 d35443
Rose bun gown a93660 fadc98
Seth bowler vest 524054 e5ba63
Belle bob gown 37a0ac f3ecac
Eli curls suit 734a97 86ecdc
Jade pony jacket 1b887d f9c660
Hugo top suit 272438 f35e69
Faye crown gown a878ce ffd773
Puck wizard robe 49339c ffde72
Dawn crown dress 326ab5 ffd25c
Rune hood robe 00675e 91ede2
Opal buns tutu 9065e8 f5acdc
Pax horns cape 493069 f37561
Iris flower gown c14486 f6dc88
Elio sunhat robe eb7946 f9e087
Aster star cape 3264bc ffdf62
Wren feather vest 40846b fcb958
Vega antenna space 8256db 5ae4d7
Bean ears hoodie f0b751 764535
Kiki cat dress f384b1 764579
Bun rabbit overalls 9592ea ffe7eb
Toby frog hoodie 75c254 ffe988
Mochi panda sport ffffff 262b39
Coco ears apron 9f6346 f4cfaa
Nori cat hoodie 283655 7dcdfa
Dot flower tutu e85d70 ffe778
Mint rabbit jacket 4cc5ad d7fff7
Sunny frog overalls ffbc37 6bcc62
Kit quiff jacket 1e2947 ef5274
Indy ranger coat b0754c ffcd84
Zoe buns hoodie 7750de f799dd
Sam spiky stripe 2461df ffffff
Lark feather smock da6163 412c60
Teo specs hoodie 09838c f3e481
Uma flower dress fb9257 5d3773
Luca bowler stripe f4c756 37415e
Yara braid coat 2f5894 f08d53
Axel visor jacket 3e3a65 41e5fa
Maya hijab sport 3e5e9d f7bec9
Rafi kufi jacket 77472d e5a844
Sora bun robe 307baa f19d86
Lumi toque hoodie b84663 a8e5ee
Juno star tutu 5276de f2cc52
Amani wrap gown b43b55 f7cf62
Jasper top cape 453d84 de8cc9
Alma sunhat dress f7ae31 825031
Tariq shemagh thobe 30455d f1d5bc
Zuri curls overalls 985ace f5ba42`.split('\n');
for(const row of designs){
 const [name,hat,cut,base,trim]=row.split(' '),c='#'+base,a='#'+trim;
 const hair=['#302331','#1e2635','#884935','#493549','#382e26'][outfits.length%5];
 let back='',front='';
 const path=(d,f=c,w=4)=>'<path d="'+d+'" fill="'+f+'" stroke-width="'+w+'"/>',dot=(x,y,r,f)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'" stroke-width="4"/>';
 const cap=path('M-63-18Q-61-73 0-73Q62-74 63-18Z',c);
 const brim=path('M-73-28Q-4-38 73-28L73-16H-73Z',a);
 const side=path('M-65 16Q-85-78 0-75Q88-75 64 16L74 76L36 66L0 90L-47 63L-78 72Z',hat==='shemagh'?'#ffede8':hat==='ghutra'?'white':c);
 const fringe=path('M-61-9Q-67-67 0-65Q54-64 61-16Q27-13 9-42Q-8-19-61-9Z',hair);
 switch(hat){
 case 'ghutra':case 'shemagh':back=side;front=path('M-61-14Q-58-83 0-78Q64-75 63-13L27-35L0-28L-30-37Z','white');if(hat==='shemagh')front+='<path d="M-51-43L-33-30M-36-57L-7-32M-7-61L23-36M14-59L48-30M45-48L28-34M23-58L-4-32M-6-58L-32-37M-26-55L-53-33" stroke="#cd3547" stroke-width="5"/>';front+=path('M-56-50Q0-72 56-50L59-40Q0-58-59-40Z',ink);break;
 case 'hijab':case 'wrap':case 'hood':back=side;front=path('M-58-9Q-46-50 0-51Q45-50 58-9Q53-70 0-68Q-56-66-58-9Z',c)+path('M-59 24Q-36 64 34 61L-9 76Q-60 61-59 24Z',a);if(hat==='wrap')front+=dot(42,-54,16,a);break;
 case 'turban':front=cap+path('M-64-23Q-42-67 47-56L61-30Q-18-43-54-12Z',a);break;
 case 'kufi':front=path('M-55-26L-47-62Q0-79 47-62L55-26Q0-40-55-26Z',c)+path('M-52-43L-26-51L0-42L26-51L52-43','none',4).replace('fill=', 'stroke="'+a+'" fill=');break;
 case 'bob':case 'braid':case 'pony':case 'bun':case 'buns':case 'flower':case 'specs':
 back=hat==='bob'?path('M-68 44Q-86-70 0-72Q83-72 69 44Z',hair):hat==='braid'?[0,1,2,3,4].map(j=>dot(-57-6*sin(j),j*22,15-j,hair)).join(''):hat==='pony'?path('M-42-32Q-118-92-91 35Q-57 24-42-32Z',hair):hat==='bun'?dot(0,-67,25,hair):hat==='buns'?dot(-48,-53,25,hair)+dot(48,-53,25,hair):'';
 front=fringe;if(hat==='flower')front+=[0,1,2,3,4].map(j=>dot(44+14*cos(j*1.257),-42+14*sin(j*1.257),10,a)).join('')+dot(44,-42,7,c);
 if(hat==='specs')front+='<g stroke-width="4" fill="none"><rect x="-43" y="-13" width="39" height="32" rx="9"/><rect x="4" y="-13" width="39" height="32" rx="9"/><path d="M-4 0H4"/></g>';break;
 case 'curls':front=[0,1,2,3,4,5].map(j=>dot(-53+j*21,-32-21*sin(j*.63),18,hair)).join('');break;
 case 'quiff':case 'spiky':front=path(hat==='quiff'?'M-60-16Q-60-64-30-61Q0-94 55-68L42-53Q64-41 61-18L26-39Q-12-8-60-16Z':'M-61-12L-70-53L-41-44L-33-80L-6-56L15-87L29-52L60-67L61-15Q0-42-61-12Z',hair);break;
 case 'chef':front=path('M-52-22L-52-49C-92-54-62-99-31-80Q-3-117 31-80C71-99 85-54 52-49L52-22Z','white')+path('M-51-34H51','none',3);break;
 case 'wizard':case 'star':front=path('M-57-25L-12-104L58-25Z',c)+brim+dot(-11,-95,11,a);break;
 case 'crown':front=path('M-50-22L-64-78L-26-50L0-87L26-50L64-78L50-22Z',a)+dot(0,-45,10,c);break;
 case 'ears':case 'panda':case 'frog':case 'rabbit':case 'cat':case 'horns':case 'antenna':
 for(const d of [-1,1]){let x=d*46;back+=hat==='cat'||hat==='horns'?path('M'+d*18+'-46L'+d*68+'-86L'+d*60+'-8Z',a):hat==='rabbit'?'<ellipse cx="'+d*28+'" cy="-68" rx="15" ry="36" fill="'+a+'" stroke-width="5"/>':hat==='antenna'?path('M0-22L'+x+'-83','none',6)+dot(x,-83,10,a):dot(x,-50,21,hat==='panda'?ink:c)+dot(x,-50,10,hat==='frog'?ink:a)}
 front=path('M-60-17Q-44-66 0-63Q45-67 60-17Q0-44-60-17Z',c);break;
 case 'space':back=dot(0,0,76,a);front=path('M-50-26Q-41-45-24-48','none',6).replace('fill=', 'stroke="#8bcef8" fill=');break;
 case 'beret':front=path('M-64-23Q-97-55-33-70Q48-86 66-32Z',c)+dot(-15,-74,7,a);break;
 case 'sailor':front=path('M-55-23L-68-63Q0-45 68-63L55-23Z','white')+path('M-54-31H54','none',6);break;
 case 'band':case 'visor':front=fringe+(hat==='band'?brim:path('M-59-33L68-38L85-23H-59Z',a));break;
 default:front=hat==='top'?path('M-44-23L-53-89H53L44-23Z',c):cap;
 if(hat==='toque')front+=dot(0,-77,14,a);
 if(hat==='feather')front+=path('M20-41Q23-105 70-89Q69-59 20-41',a);
 if(hat==='hardhat')front+=path('M-9-28V-74H9V-28Z',a);
 front+=hat==='cap'?path('M-60-26L86-28L92-16H-60Z',a):hat==='sunhat'||hat==='ranger'?path('M-96-19Q-54-47 96-19Q23-6-96-19Z',a):brim;
 }
 outfits.push([name,'<g stroke-width="4">'+back+'</g>','<g stroke-width="4">'+front+'</g>','']);
 wardrobe.push({hat,cut,c,a});
}
function clothing(i,P,sx,sy,hx,hy){
 const w=wardrobe[i];if(!w)return '';
 const {cut,c,a}=w, long=['thobe','bisht','robe','gown','abaya'].includes(cut),skirt=['tutu','dress','coat','apron','smock'].includes(cut);
 const hem=long?min(hy+79,Math.max(P.feet[0][1],P.feet[1][1])-10):hy+(skirt?29:6);
 const width=long?max(36,min(70,abs(P.feet[0][0]-P.feet[1][0])*.48+15)):skirt?cut==='tutu'?56:39:25;
 const sway=long?(P.feet[0][0]+P.feet[1][0])*.24:0;
 const line=(d,col=a,sz=5)=>'<path d="'+d+'" stroke="'+col+'" stroke-width="'+sz+'" fill="none"/>';
 const shape=(d,col)=>'<path d="'+d+'" fill="'+col+'" stroke-width="4"/>';
 let b=shape('M'+(sx-21)+' '+(sy-9)+'L'+(sx+21)+' '+(sy-9)+'L'+(hx+width+sway)+' '+hem+'Q'+(hx+sway)+' '+(hem+8)+' '+(hx-width+sway)+' '+hem+'Z',c);
 if(['bisht','coat','jacket','suit','vest','cape','robe'].includes(cut))b+=shape('M'+(sx-12)+' '+sy+'L'+(sx+12)+' '+sy+'L'+(hx+width*.48+sway)+' '+hem+'H'+(hx-width*.48+sway)+'Z',cut==='bisht'?'white':a);
 if(cut==='thobe'||cut==='abaya'||cut==='bisht')b+=line('M'+sx+' '+sy+'l0 35',cut==='bisht'?ink:a,3)+line('M'+(sx-11)+' '+(sy+1)+'l11 8 11-8',a,4);
 if(['dress','gown','tutu','smock','robe'].includes(cut))b+=line('M'+(hx-25)+' '+(hy-7)+'h50',a,8);
 if(['jersey','stripe','sport','space','sailor'].includes(cut))for(let j=0;j<(cut==='stripe'?4:2);j++)b+=line('M'+(mix(sx,hx,.28+j*.17)-20)+' '+(sy+13+j*10)+'h40',a,5);
 if(['apron','overalls','hoodie'].includes(cut))b+=shape('M'+(hx-15)+' '+(hy-22)+'h30v13q-15 12-30 0Z',a)+line('M'+(sx-11)+' '+sy+'v16m22-16v16',a,4);
 if(cut==='suit')b+=shape('M'+sx+' '+sy+'l-6 28 6 8 6-8Z',ink);
 return '<g stroke-width="4">'+b+'</g>';
}

const gestureIcons={16:'M12 9v12M4 3l8 9 8-9M8 21l4-5 4 5',17:'M4 7l6 8m-3-11 5 7m5-7-5 7m8-4-6 8M7 17l5 4 5-4',18:'M10 4h1M11 8v5l6 2-4 6M11 9h9',19:'M12 4h.1M3 9h18M12 9v12m0-7 8-2',25:'M10 4h.1M10 8l2 6-4 7m4-7 9-5M4 12l6-4',29:'M16 4h.1M6 9l5-3 4 5h6M15 11l-5 4H3m7 0 5 2-1 5',30:'M9 10v2m6-2v2M2 9l3 6 3-2m8 0 3 2 3-6M10 17h4',31:'M12 7h.1M3 4l9 10 9-10M12 14v7'};
const humanModes=['Idle','Listening','Thinking','Talking','Happy','Sad','Surprised','Sleeping','Dance','Wink','Shy','Laugh','Dizzy','Nod','Sneeze','Celebrate','Stretch','Clap','Squat','Balance','Scared','Angry','Excited','Love','Sing','Kick','Bow','Shiver','Peek','Sprint','Shrug','Cheer','Walk','Run','Jump','Wave'];
const clamp01=n=>max(0,min(1,n)),ease=n=>smooth(clamp01(n)),mix=(a,b,k)=>a+(b-a)*k;
let previousPose=null, transitionPose=null;
function gait(m,u,i){
 const running=m!==32, sprint=m===29;
 const time=u*[1,.96,1.04,1.02,.98][i%5]/(sprint?.48:running?.62:1.04);
 const rate=PI/(sprint?1.55:running?1.95:2.9),span=sprint?98:running?111:120;
 const root=n=>span*sin(rate*n),facing=n=>Math.tanh(5*cos(rate*n));
 const x=root(time),dir=facing(time),stance=running?.345:.60;
 const feet=[0,.5].map((offset,j)=>{
  const cycle=Math.floor(time-offset),start=cycle+offset,p=time-start;
  const mid=start+stance/2,travel=clamp01((p-stance)/(1-stance));
  const contact=n=>root(n)+(j?1:-1)*16*(1-abs(facing(n)));
  const swing=ease(travel),lift=sin(PI*travel)**2;
  const heel=running?24*sin(PI*travel)**2*(1-travel):0;
  let ax=mix(contact(mid),contact(mid+1),swing)-x-heel*dir;
  const ay=145-(running?52:21)*lift*(1.34-.72*travel);
  const toe=mix(facing(mid),facing(mid+1),swing);
  return {x:ax,y:ay,side:toe,angle:lift*(running?1.12:.45)*(1-1.6*travel),ground:p<=stance,phase:p};
 });
 const compression=cos(4*PI*(time-stance/2));
 const limit=max(...feet.map(f=>f.y-Math.sqrt(max(0,97.9**2-f.x**2))));
 return {x,dir,feet,hip:max(limit,running?54+9*compression:57+3*compression),drive:sin(2*PI*(time-stance/2)),running};
}
const extras=['Rain walk','Gusts','Sunshine','Heat','Snow','Storm','Puddles','Breeze','Climb','Stairs','Hike','Rope climb','Tiptoe','Ice skate','Ski','Moonwalk','Guitar','Drums','Violin','Piano','Maracas','Conduct','DJ','Flute','Coffee','Type','Photo','Draw','Call','Kite','Watering','Telescope','Jump rope','Weights','Football','Hula hoop','Tennis','Yoga','Basketball','Medal'];
function extraPose(i,m,u,P){
 const {sin,cos,abs,PI}=Math,z=PI*2*u,a=sin(5*u),b=sin(2.4*u),k=sin(z),v=cos(z),h=abs(k),w=(u%2)/2;
 const arms=(l,r)=>{P.left=l;P.right=r};
 const walk=(rate,lean)=>{
  const g=gait(32,u*rate,i);
  P.x=g.x*.59;P.hip=g.hip;P.lean=lean*g.dir;P.look=g.dir*10;
  P.feet=g.feet.map(f=>[.59*f.x,f.y,f.side,f.angle]);
  P.bend=g.feet.map((_,j)=>g.dir+(1-abs(g.dir))*(j?1:-1));
  arms([g.drive*32*g.dir-13,58],[-g.drive*32*g.dir+13,58]);return g;
 };
 switch(m){
 case 60:walk(.86,7);P.right=[76,8];P.tilt=-5;break;
 case 61:P.shift=-9-6*a;P.lean=25+7*b+4*a;P.hip=68+5*a;P.tilt=13;P.feet=[[-53,145,-1,0],[44,145,1,0]];arms([-68,17-10*a],[56,-29+5*b]);break;
 case 62:P.tilt=-8+5*b;P.down=-10;P.look=12;arms([-42,51],[62,-39+4*b]);break;
 case 63:P.hip=66+3*b;P.drop=10+4*b;P.tilt=-9;arms([-17,44],[61+7*a,13+17*sin(10*u)]);break;
 case 64:P.hip=60+4*b;P.tilt=7*b;P.down=-11;arms([-64,4-11*b],[65,3+11*b]);break;
 case 65:{let j=Math.exp(-(((u%2.6-.61)/.19)**2));P.hip=62+29*j;P.drop=9*j;P.lean=-13*j;P.tilt=9;arms([-55,-25-9*j],[55,-25-9*j]);break}
 case 66:{let lift=abs(sin(3.2*u));P.air=lift*34;P.hip=62-P.air;P.feet=[[-38,145-P.air,-1,0],[38,145-P.air,1,0]];arms([-62,31-58*lift],[62,31-58*lift]);break}
 case 67:P.shift=8*b;P.lean=-16*b;P.tilt=10*b;arms([-71,15+18*b],[71,15-18*b]);break;
 case 68:case 71:{
  let q=u*(m===68?.76:.95),n=2*PI*q;
  P.hip=61+4*cos(2*n);P.shift=6*sin(n);P.lean=-P.shift;P.down=-11;P.tilt=3*sin(n);
  const reach=(side,j)=>{let phase=(q+j*.5)%1,hold=phase<.62,back=clamp01((phase-.62)/.38);
   const step=phase-ease(back)-.31,lift=sin(PI*back)**2;
   return [side*(m===68?51+12*lift:16+27*lift),step*88]}
  const A=reach(-1,0),B=reach(1,1);
  arms([A[0],A[1]-10-(P.hip-56)],[B[0],B[1]-10-(P.hip-56)]);
  P.feet=[[m===68?-33:-18,122+B[1],1,0],[m===68?33:18,122+A[1],-1,0]];break}
 case 69:{const q=u*.81;P.lean=12;P.look=11;P.hip=49+4*cos(4*PI*q);
  P.feet=[0,1].map(j=>{const f=(q+.5*j)%1,t=clamp01((f-.52)/.48),s=f-ease(t)-.26;return [-108*s,127+48*s-21*sin(PI*t)**2,1,0]});
  P.bend=[1,1];arms([-37+27*sin(2*PI*q),48],[37-27*sin(2*PI*q),48]);break}
 case 70:walk(.77,13);P.right=[61,15+10*a];P.tilt=3*b;break;
 case 72:walk(.6,9);P.hip-=7;P.feet.forEach(f=>{f[1]-=8;f[3]=.6});arms([-64,17+11*a],[63,7-11*a]);P.look=12*b;break;
 case 73:P.x=117*sin(2*u);P.shift=13*b;P.lean=23*cos(2*u);P.hip=66+5*b;P.feet=[[-42,145-47*max(0,b),-1,0],[42,145-47*max(0,-b),1,0]];arms([-75,9+10*b],[75,12-10*b]);break;
 case 74:P.x=65*b;P.hip=79+6*a;P.lean=27*b;P.tilt=10*b;arms([-51,29+21*b],[51,29-21*b]);break;
 case 75:P.x=-94*sin(1.6*u);P.tilt=9;P.lean=14*cos(1.6*u);P.feet=[[-13+34*k,145-15*max(0,v),1,.8*max(0,v)],[13-34*k,145-15*max(0,-v),1,.8*max(0,-v)]];arms([-55,30+17*k],[35,54]);break;
 case 76:arms([-21,32+10*sin(14*u)],[57+6*a,10-2*a]);P.tilt=8*a;P.hip+=4*h;break;
 case 77:arms([-49,12+18*sin(12*u)],[49,12-18*sin(12*u)]);P.drop=5*h;P.down=8;break;
 case 78:arms([-59,0],[23+17*a,24+13*a]);P.tilt=-10;break;
 case 79:arms([-29+15*b,32+5*sin(18*u)],[28+13*b,32-5*sin(18*u)]);P.look=9*b;P.down=9;P.drop=4*h;break;
 case 80:arms([-63,17+26*k],[63,17-26*k]);P.shift=9*k;P.tilt=9*k;break;
 case 81:arms([-54,5+29*a],[51+12*v,14-36*k]);P.lean=10*a;break;
 case 82:arms([-57,-19],[37+9*cos(9*u),43+8*sin(9*u)]);P.tilt=8*k;P.hip+=6*h;break;
 case 83:arms([13,-6],[62,4+4*b]);P.tilt=6;P.look=9;break;
 case 84:{let sip=ease((1-cos(u*2.7))*.5);P.right=[49-34*sip,38-49*sip];P.tilt=-6*sip;P.down=8;break}
 case 85:arms([-21+6*b,41+4*sin(21*u)],[21+6*b,41-4*sin(21*u)]);P.down=12;P.drop=4*h;break;
 case 86:arms([-28,-12],[28,-12]);P.look=8*b;P.tilt=4*b;break;
 case 87:arms([-35,34],[8+17*cos(5*u),27+11*sin(8*u)]);P.down=10;P.tilt=5*b;break;
 case 88:P.right=[63,-20+3*b];P.left=[-53,25+23*a];P.tilt=10;break;
 case 89:P.right=[55,13+16*a];P.lean=-10;P.down=-12;P.look=13;P.tilt=-9;break;
 case 90:P.right=[58,32+8*b];P.lean=15;P.look=12;P.down=12;break;
 case 91:arms([36,-31],[64,-27+6*b]);P.tilt=-11;P.look=14;P.down=-7;break;
 case 92:{let lift=max(0,cos(9*u));P.hip=60-30*lift;P.air=30*lift;P.feet=[[-18,145-P.air,-1,0],[18,145-P.air,1,0]];arms([-64,25+7*sin(9*u)],[64,25+7*sin(9*u)]);break}
 case 93:arms([-56,12+42*b],[56,12-42*b]);P.hip+=6*abs(b);break;
 case 94:P.feet=[[-18,145,-1,0],[42+10*a,145-34*max(0,a),1,0]];P.lean=-12;P.look=11;P.down=12;arms([-65,12],[56,37]);break;
 case 95:P.shift=18*k;P.lean=-18*k;P.hip+=4*v;arms([-65,-10],[65,-10]);break;
 case 96:P.right=[50+16*a,18+24*a];P.left=[-57,26];P.look=13;P.hip+=13*h;P.lean=10*a;break;
 case 97:P.feet=[[0,145,-1,0],[8,92,-1,.4]];P.lean=4*b;arms([-14,14],[14,14]);P.tilt=3*b;break;
 case 98:{let shot=sin(PI*w)**4;P.hip=71-41*shot;P.air=24*shot;P.feet=[[-27,145-P.air,-1,0],[27,145-P.air,1,0]];arms([19+20*shot,36-72*shot],[58,36-75*shot]);P.look=13;P.down=-10;break}
 case 99:P.hip+=4*b;P.tilt=7*b;P.right=[68,-24+9*a];P.left=[-15,44];break;
 }
 return P;
}
function details(m,u,P,sy){
 let back='',front='';
 const X=P.shift+P.lean,L=X+P.left[0],Y=sy+P.left[1],R=X+P.right[0],Z=sy+P.right[1],a=sin(5*u),b=sin(2.4*u),k=sin(2*PI*u),w=(u%2)/2;
 const blue='#2775ef',gold='#ffb329',pink='#f65477',mint='#16bc94',wood='#c5793d',white='#fff';
 const path=(d,c=ink,width=4,f='none')=>'<path d="'+d+'" stroke="'+c+'" stroke-width="'+width+'" fill="'+f+'" stroke-linecap="round" stroke-linejoin="round"/>';
 const line=(x,y,j,l,c=ink,r=4)=>path('M'+x+' '+y+'L'+j+' '+l,c,r);
 const oval=(x,y,r,s,c,o=ink)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+r+'" ry="'+s+'" fill="'+c+'" stroke="'+o+'" stroke-width="3"/>';
 const dot=(x,y,r,c,o=ink)=>oval(x,y,r,r,c,o);
 const box=(x,y,W,H,c,r=5)=>'<rect x="'+x+'" y="'+y+'" width="'+W+'" height="'+H+'" fill="'+c+'" rx="'+r+'" stroke="'+ink+'" stroke-width="3"/>';
 const at=(x,y,r,svg)=>'<g transform="translate('+x+' '+y+') rotate('+r+')">'+svg+'</g>';
 if([60,61,62,63,64,65,66,67].includes(m)){
 for(let j=0;j<32;j++){
 let x=((j*107-u*(m===61?290:44))%500+500)%500-250-P.x,y=(j*83+u*(m===64?52:310))%355-197;
 if(m===60||m===65||m===66)back+=line(x,y,x-5,y+13,'#6aa8ee',2.4);
 if(m===64)back+=dot(x+11*sin(u+j),y,2.7,'white','#a2cde9');
 if((m===61||m===67)&&j<13)back+=at(x,j*25-163+18*sin(3*u+j),j*61+u*130,oval(0,0,9,4,j%2?mint:gold,'none'));
 }
 if(m===60){front+=path('M'+R+' '+Z+'L'+(R+8)+' -23V-166',ink,4);front+=path('M'+(R-178)+' -159q18-52 103-52t104 52q-34-14-68 0q-34-14-68 0q-36-14-71 0',ink,4,blue)+path('M'+(R-75)+' -210q33 12 35 50m-35-50q-34 12-36 50','#a3daff',3)}
 if(m===61||m===67)for(let j=0;j<5;j++)back+=path('M'+(215-((u*(m===61?330:135)+j*92)%495))+' '+(j*60-133)+'h-67q-20 1-15-13t19 0','#8badd2',3);
 if(m===62||m===63){back+=dot(142,-128,29,gold,'#ef8c20');for(let j=0;j<10;j++)back+=at(142,-128,j*36+u*22,line(38,0,48,0,'#ef8c20',5))}
 if(m===63){front+=at(R,Z,24*a,path('M0 0L-26-23Q0-47 26-23Z',ink,3,pink)+line(0,0,0,-31,white,2));for(let j=0;j<3;j++)front+=dot(-51-j*8,-90+((u*65+j*21)%60),4,'#47aef8','none')}
 if(m===65){back+=path('M-159-119q-23-33 10-39q18-39 49-9q38-6 34 31q0 17-28 17Z','#526582',3,'#8294af');if(u%2.6>.34&&u%2.6<.86)back+=path('M-115-116l-25 46h24l-13 34 43-52h-25l15-28Z','#dc931b',2,gold)}
 if(m===66){back+=oval(0,147,98,8,'#99dafa','#6eafdc');for(let j=0;j<12;j++){let p=(u*3.2/PI)%1;front+=dot((j%2?1:-1)*(34+p*(j+7)*4),142-abs(sin(PI*p))*(15+j*4),3,'#66c4f7','none')}}
 }
 if(m===68||m===71){
 const ladder=m===68,D=ladder?51:16;
 for(let j of [-1,1])back+=line(D*j,-179,D*j,164,ladder?wood:'#916342',ladder?9:6);
 for(let j=-5;j<5;j++){let y=-37.28+44*j+(u*(ladder?.76:.95)*88)%44;if(y> -180&&y<166)back+=line(-D,y,D,y,ladder?'#a95b2f':'#e6a14e',6)}
 }
 if(m===69){for(let j=-3;j<=5;j++){let x=108*(j*.5-(u*.81)%.5+.26),y=127-x*48/108+5;back+=path('M'+(x-28)+' '+(y+24)+'v-24h54','#788ca9',5)}}
 if(m===70){back+=box(X-44,sy-6,43,61,wood,12);front+=line(R,Z-12,R+17,146,wood,6)}
 if(m===73||m===74)for(const [x,y] of P.feet)front+=path('M'+(x-(m===74?56:16))+' '+(y+5)+'h'+(m===74?105:32)+'q11 0 15-8',m===74?pink:blue,5);
 if(m===68||m===71){front+=dot(L,Y,6,ink)+dot(R,Z,6,ink)}
 if(m===75)back+=dot(-155,-95,37,'#d7e4ff','#91a9ce')+dot(-141,-108,29,'#edf1fa','none');
 if(m>=76&&m<=83)for(let j=0;j<3;j++){let p=(u*.65+j/3)%1;back+=at(92+42*p,-26-119*p,12*sin(6*p),'<g opacity="'+sin(PI*p)+'">'+dot(0,0,5,blue,blue)+path('M5 0v-19l9 4',blue,4)+'</g>')}
 switch(m){
 case 76:front+=at(X,sy+28,-16,box(-8,-6,86,12,wood)+oval(-28,0,32,25,gold)+oval(1,0,20,19,gold)+dot(-11,0,10,ink)+line(-39,0,73,0,white,2))+dot(L,Y,6,ink);break;
 case 77:for(let j of [-1,1])front+=box(j*34-31,49,62,34,pink)+oval(j*34,49,31,9,white);front+=line(L,Y,-25,Y+19,wood,5)+line(R,Z,25,Z+19,wood,5);break;
 case 78:front+=at(-20,4,10,box(-59,-4,69,9,wood)+oval(0,0,27,13,wood)+line(-54,0,20,0,white,2))+line(R,Z,R-46,Z-51,ink,4);break;
 case 79:front+=box(-79,39,158,32,white);for(let j=-7;j<=7;j++)front+=line(10*j,40,10*j,55,ink,5);front+=dot(L,Y,5,ink)+dot(R,Z,5,ink);break;
 case 80:for(let [x,y,j] of [[L,Y,-1],[R,Z,1]])front+=at(x,y,28*j+19*k,line(0,0,0,-21,wood,6)+oval(0,-29,12,16,j===1?gold:pink));break;
 case 81:front+=line(R,Z,R+26+18*a,Z-46,ink,4);break;
 case 82:front+=box(-81,29,162,43,'#354467')+dot(-36,50,18,ink)+dot(36,50,18,ink)+dot(-36,50,6,mint)+dot(36,50,6,pink)+dot(R,Z,6,white);break;
 case 83:front+=line(1,-11,R+24,Z+3,gold,9);for(let j=0;j<4;j++)front+=dot(18+j*10,-8+j*2+b*j,1.8,ink);break;
 case 84:front+=at(R,Z,-12+10*b,oval(13,0,11,8,white)+box(-16,-13,30,27,mint)+oval(-1,-12,14,4,wood));break;
 case 85:front+=box(-49,6,98,61,'#465b81')+box(-57,64,114,7,'#9babc7')+dot(0,35,6,white,'none');break;
 case 86:front+=box(X-32,sy-32,64,38,'#425371')+dot(X,sy-13,14,'#99c7ff')+dot(X,sy-13,7,ink)+box(X-23,sy-38,16,6,gold);if(u%1.8<.24)front+=at(X+33,sy-35,u*30,path('M0-15L4-4L15 0L4 4L0 15L-4 4L-15 0L-4-4Z',gold,2,white));break;
 case 87:front+=box(-37,2,68,61,white)+path('M-24 47l17-21 11 13 9-7 11 15Z',mint,3)+line(R-9,Z+8,R+14,Z-14,gold,6);break;
 case 88:front+=at(R,Z-17,-14,box(-10,-24,20,45,'#324463')+box(-6,-18,12,29,'#53e1be',2));break;
 case 89:front+=path('M'+R+' '+Z+'Q150 20 '+(155+17*b)+' -103','#526582',2)+at(155+17*b,-104,12*a,path('M0-43L32-6L0 32L-32-6Z',ink,3,pink)+path('M0-43V32M-32-6H32',white,2));break;
 case 90:front+=at(R,Z,16+9*b,box(-19,-8,40,31,blue)+path('M17 8L47-9',blue,8));back+=box(99,120,40,25,wood)+line(119,119,119,90,mint,4)+dot(119,87,11,pink);for(let j=0;j<4;j++)front+=dot(121+j*3,Z+14+((u*65+j*9)%33),2.6,blue,'none');break;
 case 91:front+=at(X+21,sy-49,-18+6*b,box(0,-7,68,14,blue)+box(50,-11,41,22,gold)+box(87,-15,8,30,ink));break;
 case 92:front+=path('M'+L+' '+Y+'Q0 '+(cos(9*u)>0?270*cos(9*u):389*cos(9*u))+' '+R+' '+Z,blue,4);break;
 case 93:for(let [x,y] of [[L,Y],[R,Z]])front+=line(x-22,y,x+22,y,ink,6)+box(x-24,y-12,11,24,blue,3)+box(x+13,y-12,11,24,blue,3);break;
 case 94:front+=dot(70,116-80*abs(sin(2.5*u-PI/4)),17,white)+dot(70,116-80*abs(sin(2.5*u-PI/4)),6,ink);break;
 case 95:front+=at(12*k,51,9*cos(2*PI*u),oval(0,0,83,13,'none',pink));break;
 case 96:front+=at(R,Z,28+20*a,line(0,0,0,-29,ink,6)+oval(0,-49,17,25,'#98ead5',mint))+dot(122+42*cos(5*u),-26-51*abs(a),8,gold);break;
 case 97:back+=box(-105,145,210,8,mint);break;
 case 98:{let f=clamp01((w-.48)/.5);front+=dot(R+7+108*f,Z-14-121*4*f*(1-f),17,'#ff912a');break}
 case 99:front+=path('M-23-2L0 33L23-2',blue,8)+dot(0,35,16,gold)+dot(0,35,7,'#ffdf67','#f39a12');break;
 }
 return [back,front];
}

function poseAt(i,m,u,speech=0,tap=5){
 const a=sin(5*u),b=sin(2.4*u),beat=sin(7*u),s=abs(beat),d=sin(3*u),p=(u%1.36)/1.36;
 const pose={x:0,hip:55,shift:0,lean:3*b,tilt:2*b,look:0,down:0,drop:0,air:0,
 left:[-47,62],right:[47,62],feet:[[-32,145,-1,0],[32,145,1,0]],bend:[-1,1]};
 if(m>=60)return extraPose(i,m,u,pose);
 let l=pose.left,r=pose.right;
 if(i===1||i===4)l.splice(0,2,-15,49);
 if(i===3||i===4)r.splice(0,2,15,49);
 if(m===32||m===33||m===29){
  const g=gait(m,u,i);pose.x=g.x;pose.hip=g.hip;pose.lean=g.dir*(g.running?20:7);pose.look=12*g.dir;pose.tilt=3*g.dir;
  pose.feet=g.feet.map(f=>[f.x,f.y,f.side,f.angle]);
  pose.bend=g.feet.map((f,k)=>g.dir+(1-abs(g.dir))*(k?1:-1));
  pose.air=min(...g.feet.map(f=>145-f.y));
  for(let k=0;k<2;k++){
   let swing=(k?-1:1)*g.drive,back=g.running?1.06:.68;
   const upper=swing*back-(g.running?.31:.14),lower=upper+(g.running?1.52:.49),side=k?1:-1;
   let hx=(39*sin(upper)+38*sin(lower))*g.dir+side*(1-abs(g.dir))*39;
   let hy=(39*cos(upper)+38*cos(lower))*abs(g.dir)+56*(1-abs(g.dir));
   pose[k?'right':'left']=[hx,hy];
  }
  pose.elbows=[g.dir,g.dir];
 }else switch(m){
 case 0:pose.shift=3*b;pose.hip+=1.3*b;break;
 case 1:pose.tilt=13;pose.lean=10;pose.right=[61,-30+3*b];pose.look=8;break;
 case 2:pose.right=[19,-16];pose.left=[17,31];pose.tilt=-9;pose.look=-10;pose.down=-8;break;
 case 3:{const emphasis=sin(4.4*u)*.5+.5,level=speech*12;pose.lean=6*b;pose.tilt=4*a;pose.drop=3*speech;pose.right=[60+7*a,27-34*emphasis-level];pose.left=[-50-14*emphasis,32+19*d-level];break}
 case 4:pose.hip+=6*s;pose.left=[-66,-24+12*a];pose.right=[66,-24-12*a];break;
 case 5:pose.hip+=8;pose.drop=13;pose.down=12;pose.tilt=9;pose.left=[-24,72];pose.right=[24,72];break;
 case 6:pose.left=[-54,-33];pose.right=[54,-33];pose.hip+=7;break;
 case 7:pose.hip=86+2*b;pose.lean=-15;pose.tilt=-24;pose.left=[-40,-18];pose.right=[-27,-9];pose.drop=12;break;
 case 8:pose.shift=19*beat;pose.hip=65-10*s;pose.lean=-28*beat;pose.tilt=14*beat;pose.left=[-51,42*beat-6];pose.right=[51,-42*beat-6];pose.feet=[[-46,145-24*max(0,beat),-1,0],[46,145-24*max(0,-beat),1,0]];break;
 case 9:pose.tilt=-10;pose.right=[58,-33];break;
 case 10:pose.tilt=12;pose.down=11;pose.left=[-6,50];pose.right=[6,50];pose.feet=[[-19,145,1,0],[19,145,-1,0]];break;
 case 11:pose.drop=9*s;pose.hip+=6*s;pose.left=[-10,32];pose.right=[10,34];pose.tilt=6*a;break;
 case 12:pose.shift=11*d;pose.lean=20*a;pose.tilt=17*b;pose.left=[-68,24*d];pose.right=[68,-24*d];break;
 case 13:pose.drop=12*s;pose.down=12*s;pose.tilt=3*b;break;
 case 14:{let j=Math.exp(-(((u%2-.94)/.15)**2));pose.drop=18*j;pose.hip+=13*j;pose.right=[15,-11];pose.lean=16*j;break}
 case 15:case 31:pose.left=[-62,-40+10*beat];pose.right=[62,-40-10*beat];pose.hip+=7*s;pose.tilt=6*a;break;
 case 16:pose.lean=23*b;pose.left=[-60,-45];pose.right=[60,-45];pose.tilt=8*b;break;
 case 17:{let w=5+51*(.5+.5*cos(9*u));pose.left=[-w,22];pose.right=[w,22];pose.hip+=3*s;break}
 case 18:{let squat=(1-cos(u*3.6))/2;pose.hip+=49*squat;pose.lean=19*squat;pose.left=[-58,44-52*squat];pose.right=[58,44-52*squat];pose.feet=[[-44,145,-1,0],[44,145,1,0]];break}
 case 19:pose.left=[-76,4*b];pose.right=[76,-4*b];pose.feet=[[0,145,-1,0],[58,84+7*b,1,.6]];pose.lean=-9;break;
 case 20:pose.left=[-36,-12];pose.right=[36,-12];pose.lean=4*sin(35*u);pose.hip+=18;break;
 case 21:pose.left=[-16,45];pose.right=[16,45];pose.lean=5*b;pose.drop=7;break;
 case 22:pose.hip+=12*s;pose.left=[-54,-25+12*a];pose.right=[54,-25-12*a];break;
 case 23:pose.left=[-7,18];pose.right=[7,18];pose.tilt=9*b;break;
 case 24:pose.right=[12,-12];pose.left=[-66,17+24*d];pose.tilt=9*d;break;
 case 25:{let k=sin(PI*p)**4;pose.feet=[[-18,145,-1,0],[30+63*k,145-95*k,1,-.8*k]];pose.lean=-22*k;pose.left=[-60,26-31*k];pose.right=[41,42];break}
 case 26:{let bow=(1-cos(3*u))/2;pose.lean=49*bow;pose.drop=33*bow;pose.tilt=23*bow;pose.down=9*bow;pose.left=[-19,64];pose.right=[19,64];break}
 case 27:pose.left=[24,20];pose.right=[-24,23];pose.lean=4*sin(42*u);pose.hip+=9;break;
 case 28:pose.lean=29*d;pose.look=14*d;pose.tilt=16*d;pose.hip+=20-18*abs(d);pose.right=[55,-18];break;
 case 30:pose.left=[-67,14+16*b];pose.right=[67,14+16*b];pose.tilt=8*b;pose.drop=5+5*b;break;
 case 36:pose.left=[-63,-27];pose.right=[65,18];pose.lean=12*d;pose.tilt=13*d;break;
 case 37:pose.left=[-14,38];pose.right=[68,-16+12*b];pose.look=13;pose.tilt=6;break;
 case 38:pose.left=[-64,11];pose.right=[64,11];pose.hip+=18*s;pose.feet=[[-25-24*s,145,-1,0],[25+24*s,145,1,0]];break;
 case 39:pose.hip+=23;pose.left=[-64,21];pose.right=[64,21];pose.feet=[[-44,145,-1,0],[23,145-55*s,1,.2]];break;
 case 40:pose.lean=18*d;pose.tilt=-8*d;pose.right=[52,-24];pose.left=[-52,-24];pose.look=13*d;break;
 case 41:pose.left=[-61,30*a];pose.right=[61,-30*a];pose.feet=[[-24,145-44*max(0,a),-1,0],[24,145-44*max(0,-a),1,0]];pose.hip+=5*s;break;
 case 42:pose.left=[-55,15+27*a];pose.right=[55,15+27*a];pose.hip+=7*a;pose.tilt=5*b;break;
 case 43:pose.hip=94;pose.lean=18;pose.left=[-45,38];pose.right=[45,38];pose.feet=[[-55,145,-1,0],[55,145,1,0]];pose.down=8;break;
 case 44:pose.left=[-74,4];pose.right=[74,4];pose.lean=22*b;pose.tilt=-10*b;pose.feet=[[-48,145,-1,0],[48,145,1,0]];break;
 case 45:pose.left=[-5,25];pose.right=[8,25];pose.lean=6*a;pose.tilt=-9;pose.down=14;break;
 case 46:pose.left=[-23,42];pose.right=[63,-34+15*beat];pose.hip+=11*s;pose.look=10;break;
 case 47:pose.left=[-66,22];pose.right=[66,22];pose.lean=20*d;pose.hip+=12;pose.feet=[[-53,145,-1,0],[53,145,1,0]];pose.look=12*d;break;
 case 48:pose.left=[-53+16*a,36+14*beat];pose.right=[53+16*a,36-14*beat];pose.tilt=6*beat;pose.shift=12*a;break;
 case 50:pose.left=[-56,26+13*beat];pose.right=[56,26-13*beat];pose.look=12*beat;pose.down=-7;pose.hip+=4*s;break;
 case 51:pose.left=[-38,35];pose.right=[38,35];pose.down=12;pose.drop=5;pose.look=8*sin(3*u);break;
 case 52:pose.right=[70,9+6*b];pose.left=[-36,65];pose.look=14;pose.down=-8;pose.tilt=8;break;
 case 53:pose.right=[63,35-17*beat];pose.left=[-49,34];pose.down=9;pose.look=12;pose.hip+=9*(1-beat);pose.lean=7;break;
 case 54:{let k=abs(sin(5*u));pose.hip=60-30*k;pose.air=28*k;pose.feet=[[-25,145-28*k-19*max(0,a),-1,.4*k],[25,145-28*k-19*max(0,-a),1,.4*k]];pose.left=[-54,23+22*a];pose.right=[54,23-22*a];break}
 case 55:pose.right=[13,-16];pose.left=[-64,-27+19*b];pose.tilt=-9;pose.drop=5*b;break;
 case 56:pose.hip=60+5*b;pose.left=[-49-18*b,44-24*b];pose.right=[49+18*b,44-24*b];pose.drop=4*b;break;
 case 57:pose.lean=22*d;pose.tilt=10*d;pose.left=[-51,-48*max(0,-d)+18*max(0,d)];pose.right=[51,-48*max(0,d)+18*max(0,-d)];pose.down=-8;break;
 case 58:pose.shift=16*a;pose.feet=[[-30+15*a,145-18*max(0,a),-1,0],[30+15*a,145-18*max(0,-a),1,0]];pose.left=[-53,27-28*a];pose.right=[53,27+28*a];pose.lean=-15*a;break;
 case 59:pose.left=[-72,-17-9*b];pose.right=[72,-17-9*b];pose.tilt=-8;pose.hip+=5*b;break;
 case 49:pose.left=[-13,15];pose.right=[13,15];pose.drop=8+6*b;pose.down=9;pose.hip+=8;break;
 case 35:pose.lean=-7;pose.tilt=-5;pose.right=[73+12*sin(10*u),-26+6*cos(10*u)];break;
 }
 if(m===34||tap<1.1){
  const j=tap<1.1?tap:u%1.32,flight=clamp01((j-.22)/.61),h=4*flight*(1-flight),crouch=22*(Math.exp(-(((j-.13)/.085)**2))+Math.exp(-(((j-.91)/.085)**2)));
  pose.air=49*h;pose.hip=55-49*h+crouch;pose.left=[-46-26*h,60-89*h];pose.right=[46+26*h,60-89*h];pose.feet=[[-32-12*h,145-64*h,-1,.52*h],[32+12*h,145-64*h,1,.52*h]];
 }
 return pose;
}
function blendPose(old,next,k){
 if(!old||k>=1)return next;
 function blend(a,b){return Array.isArray(b)?b.map((v,i)=>blend(a[i],v)):mix(a,b,k)}
 for(let key in next)if(key in old)next[key]=blend(old[key],next[key]);
 return next;
}
function joint(x,y,endX,endY,length,side){
 const dx=endX-x,dy=endY-y,dist=max(.001,Math.hypot(dx,dy)),off=Math.sqrt(max(0,length*length-dist*dist*.25))*side/dist;
 return [(x+endX)/2+dy*off,(y+endY)/2-dx*off];
}
function drawPose(i,P){
 const [,back,top,collar]=outfits[i],hx=P.shift,hy=P.hip,sx=hx+P.lean,sy=hy-56+P.drop*.38+P.lean**2/145;
 const headX=sx+P.lean*.18,headY=sy-76+P.drop*.62,head='translate('+headX+' '+headY+') rotate('+P.tilt+')';
 let arms='',legs='',path=(d,opacity=1)=>'<path d="'+d+'" opacity="'+opacity+'" fill="none"/>';
 for(let k=0;k<2;k++){
  const side=k?1:-1,[x,y,toe,roll]=P.feet[k],knee=joint(hx,hy,x,y,49,P.bend[k]);
  legs+=path('M'+hx+' '+hy+'L'+knee+' '+x+' '+y+'l'+(14*toe*cos(roll))+' '+(14*sin(roll)),!k&&P.elbows?.77:1);
  const [dx,dy]=k?P.right:P.left,wx=sx+dx,wy=sy+dy;
  const bend=P.elbows?-P.elbows[k]:side*Math.tanh((dy-18)/10);
  const elbow=joint(sx,sy,wx,wy,39,bend);
  if(wardrobe[i]){
   const sleeve='M'+sx+' '+sy+'L'+elbow+' '+mix(elbow[0],wx,.48)+' '+mix(elbow[1],wy,.48);
   arms+='<path d="'+sleeve+'" stroke-width="20" fill="none"/><path d="'+sleeve+'" stroke="'+wardrobe[i].c+'" stroke-width="13" fill="none"/>';
   arms+=path('M'+mix(elbow[0],wx,.48)+' '+mix(elbow[1],wy,.48)+'L'+wx+' '+wy);
  }else arms+=path('M'+sx+' '+sy+'L'+elbow+' '+wx+' '+wy,!k&&P.elbows?.77:1);
 }
 let garment=clothing(i,P,sx,sy,hx,hy);
 const body='<g stroke="'+ink+'" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" fill="white">'+legs+path('M'+hx+' '+hy+'L'+sx+' '+sy+'L'+headX+' '+headY)+garment+arms+'<g transform="translate('+sx+' '+sy+')">'+collar+'</g><g transform="'+head+'">'+back+'<circle r="62" stroke-width="7"/>'+top+'</g></g>';
 return {body,head};
}
function puppet(i,m,u){return drawPose(i,poseAt(i,m,u)).body}
function humanFrame(u,dt,bl){
 let level=0;
 if(mode===3||mode===24){
  level=max(0,sin(u*15)+.43*sin(u*29))*.66;
  if(playing){level=voiceLevel()}
 }
 amp+=(level-amp)*(1-exp(-dt*30));
 const P=blendPose(transitionPose,poseAt(index,mode,u,amp,t-jump),ease(u/.19));
 previousPose=P;
 const {body,head}=drawPose(index,P);headTarget=[P.x+.89*(P.shift+1.18*P.lean),16.5+.89*(P.hip-132+P.drop+P.lean**2/145)];
 let props='';
 const sy=P.hip-56+P.drop*.38+P.lean**2/145,handX=P.shift+P.lean+P.right[0],handY=sy+P.right[1];
 const orb=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'" stroke="'+ink+'" stroke-width="3"/>';
 if(mode===50)for(let k=0;k<3;k++){
 const phase=(u*1.12+2*k/3)%2,h=phase%1,side=phase<1?1:-1;
 props+=orb(side*(112*h-56),28-31*4*h*(1-h),9,['#ff6c48','#2370ff','#19b88c'][k])}
 if(mode===51)props='<g transform="translate('+P.lean+' '+(sy+30)+')" stroke="'+ink+'" stroke-width="3" stroke-linejoin="round"><path fill="#2981ee" d="M-39-21L0-10L39-21V16L0 28L-39 16Z"/><path d="M0-10V27M-34-24L0-14L34-24" stroke="white" fill="none"/></g>';
 if(mode===52)props='<path stroke="'+ink+'" stroke-width="2" fill="none" d="M'+handX+' '+handY+'q25-42 '+(35+11*sin(u*3))+' -86"/><ellipse cx="'+(handX+35+11*sin(u*3))+'" cy="'+(handY-112)+'" rx="25" ry="31" fill="#ff5c80" stroke="'+ink+'" stroke-width="3"/>';
 if(mode===53){const h=(1+sin(7*u))/2;props=orb(handX+9,130-78*(1-Math.pow(1-h,2)),15,'#ff942c')}
 if(mode===59)for(let side of [-1,1])props+='<path fill="#ffaa17" transform="translate('+side*96+' '+(-57+9*sin(4*u))+') scale('+(1+.3*sin(6*u))+')" d="M0-22Q2-2 17 0Q2 2 0 22Q-2 2-17 0Q-2-2 0-22"/>';
 const [behind,over]=mode>=60?details(mode,u,P,sy):['',''];$('#body').innerHTML=behind+body+props+over;
 const gaze=index===2?.35:1;
 let q={dx:(px*10+P.look)*gaze,dy:(py*8+P.down)*gaze,h:17,w:10,curve:0,slant:0,wink:0,m:amp};
 if([4,8,11,15,22,23,31,34].includes(mode))Object.assign(q,{h:4,w:15,curve:-16});
 if([7,14,24,26].includes(mode))Object.assign(q,{h:3,w:14,curve:9});
 if([5,10,20,27].includes(mode))Object.assign(q,{h:10,slant:5});
 if(mode===55||mode===56)Object.assign(q,{h:3,w:14,curve:9,m:mode===55?.6+.26*sin(3*u):0});
 if([62,64,76,80,97,99].includes(mode))Object.assign(q,{h:4,w:14,curve:mode===97?10:-14});
 if([61,63,65,74].includes(mode))Object.assign(q,{h:8,slant:4,m:.26});
 if(mode===88)q.m=.48*abs(sin(10*u));
 if(mode===21)Object.assign(q,{h:8,slant:-8});
 if(mode===6||mode===20)Object.assign(q,{m:.56,h:20});
 if(mode===9)q.wink=clamp01(2*sin(u*4));
 if(mode===11)q.m=.4+.43*abs(sin(u*8));
 q.h*=1-.92*bl;
 for(let k in q)z[k]+=(q[k]-z[k])*(1-exp(-dt*(k==='h'?39:23)));
 $('#face').setAttribute('transform',head+' translate('+z.dx*.59+' '+(3+z.dy*.59)+') scale(.59)');
 $('#eyeL').setAttribute('d',eye(-1));$('#eyeR').setAttribute('d',eye(1));
 $('#blush').setAttribute('opacity',[10,23].includes(mode)?.8:0);
 $('#mouth').setAttribute('rx',z.m<.04?0:10+6*z.m);$('#mouth').setAttribute('ry',z.m<.04?0:2+13*z.m);
 $('#actor').setAttribute('transform','translate('+P.x+' 16.5) scale(.89)');
 $('#shadow').setAttribute('cx',P.x);$('#shadow').setAttribute('rx',max(19,63-P.air*.64));$('#shadow').setAttribute('opacity',[68,69,71].includes(mode)?0:.15-P.air*.002);
 $('#accents').innerHTML='';
 if(mode===31||mode===23){
  for(let j=0;j<6;j++){let v=(u*.75+j/6)%1;$('#accents').innerHTML+='<path stroke="none" fill="'+(mode===23?'#fd6688':['#ffac34','#3972ff','#ba65ef'][j%3])+'" opacity="'+sin(PI*v)+'" transform="translate('+((j%2?1:-1)*(87+56*v))+' '+(15-168*v)+') scale(.75)" d="'+(mode===23?'M0 12C-32-8-8-21 0-9C8-21 32-8 0 12':'M0-15L4-4L15 0L4 4L0 15L-4 4L-15 0L-4-4Z')+'"/>'}
 }
}
humanModes.push('Salute','Point','Jacks','Knee lift','Search','March','Flap','Crouch','Sway','Focus','High five','Lunge','Groove','Thanks','Juggle','Read','Balloon','Dribble','Skip','Yawn','Breathe','Reach','Shuffle','Ta-da');
humanModes.push(...extras);
const figures=outfits.map(([name],i)=>[name,ink,puppet(i,0,0),0,-74,.59]);
let stick=true,shapes=figures;
modes.push('Walk','Run','Jump','Wave');
faces.push('M14 4h.1M7 12l5-5 5 5m-5-5-2 8-5 5m5-5 5 1 2 5','M17 4h.1M5 10l5-3 5 4 5-1m-5 1-5 4-6-1m6 1 5 2-1 5','M12 19V4m-6 6 6-6 6 6M4 21h16','M4 8q-2 6 3 10m2-14q-1 5 4 7m0-7q0 3 4 4m-9 4q6 10 12 0');
const symbols=['M3 13q9-17 18 0H3m9 0v6q-2 4-4 0','M4 20L11 4m2 16 7-16M7 14h9M9 9h9','M8 16V6l11-3v11M8 16a3 2 0 1 1-1-2M19 14a3 2 0 1 1-1-2','M4 6h13v9q-5 8-13 0ZM17 8q9 2 0 6','M12 3a9 9 0 1 0 .1 0M3 12h18M12 3q-8 9 0 18q8-9 0-18'];
for(let k=60;k<100;k++)gestureIcons[k]=symbols[Math.floor((k-60)/8)];
Object.assign(gestureIcons,{61:'M3 7h13q5-4 0-5M2 12h17M4 17h10q5 4 0 5',62:'M12 7a5 5 0 1 0 .1 0M12 2v2m0 16v2M2 12h2m16 0h2',63:'M10 15V5a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0',64:'M12 2v20M3 7l18 10M3 17 21 7',65:'M14 2L5 14h6l-1 8 9-12h-6Z',66:'M12 2Q-3 20 12 21Q27 20 12 2Z',67:'M3 18q1-12 17-14-1 16-17 14M3 21l12-12',68:'M6 3v18M18 3v18M6 7h12M6 12h12M6 17h12',69:'M2 19h6v-5h5V9h5V4h4',85:'M4 5h16v12H4ZM2 20h20',86:'M3 7h5l2-3h4l2 3h5v13H3ZM12 10a3 3 0 1 0 .1 0',87:'M4 20l5-1L21 7l-4-4L5 15Z',88:'M7 2h10v20H7ZM11 18h2',89:'M12 2l8 7-8 10-8-10ZM12 19l3 3',93:'M2 12h20M6 5v14M18 5v14M3 8v8M21 8v8',99:'M4 2l5 10m11-10-5 10M12 10a6 6 0 1 0 .1 0'});
for(let k=36;k<humanModes.length;k++){modes.push(humanModes[k]);faces.push(['M12 4h.1M6 19l6-11 6 11M5 10l7-2 7 2','M12 4h.1M3 9h18M12 9v11','M12 4h.1M4 5l8 7 8-7M6 21l6-9 6 9','M12 4h.1M12 9v11m0-7 6-2 2 4'][k%4])}
const shapeIcons=[
'M5 7a8 8 0 1 1-1 8M5 3v5h5','M3 19Q9-8 14 19Q18 7 22 19','M12 19V4m-6 6 6-6 6 6M4 21h16','M12 3l6 13M4 15q8 9 16 0','M3 13q4-11 9 0t9 0','M2 8h10M4 13h8m3-5 5 4-5 4','M3 17l6-10 6 10 6-10','M12 11a2 2 0 1 0 2 3 5 5 0 1 0-5 4 8 8 0 1 0 2-14','M3 8l6-5 5 6-6 5zM12 20h8v-8','M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4','M4 12h16M8 4l4 4 4-4m-8 16 4-4 4 4','M5 14q7-4 14 0M3 18q9-4 18 0M12 4v4',
'M8 8q0-6 5-5t0 9v2m0 5v1','M4 12l4-3 3 3m3 0 3-3 3 3','M4 5l3 5-3 5m8-6v4m5-4v4','M3 10q3 3 6 0m3 0q3 3 6 0m-6 7h8','M7 6v5m10-5v5m-5 3a3 3 0 1 0 .1 0','M4 13q3 3 6 0m3 0q3 3 6 0m-6-9h6l-6 5h6','M4 8l6 3m10-3-6 3M8 17h8','M4 13q3-7 6 0m4 0q3-7 6 0','M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M12 11v2','M4 16l2-2m3-6v4m7-4v4m3 4 2-2','M4 11l5-3m7 3v4','M4 11q3 4 6 0m4 0q3 4 6 0',
'M3 7a9 3 0 1 0 18 0 9 3 0 1 0-18 0m5 8v2m8-2v2','M9 3l2 7 6 2-6 2-2 7-2-7-5-2 5-2zM19 3v6m-3-3h6','M5 4v9a7 7 0 0 0 14 0V4h-5v9a2 2 0 0 1-4 0V4Z','M12 3a9 9 0 1 0 .1 0M12 8a4 4 0 1 0 .1 0','M4 4v16m16-16v16M7 12h10m-4-4 4 4-4 4','M2 18a10 10 0 0 1 20 0M6 18a6 6 0 0 1 12 0','M4 20h16M12 3v13m-4-4 4 4 4-4','M2 12h6l3-8 3 16 3-8h5',faces[9],faces[25],faces[15],faces[30]];

const shapeNames=modes.slice(0,32).concat([
 'Roll','Bounce','Jump','Swing','Wobble','Glide','Zigzag','Spiral','Tumble','Stretch','Squash','Float',
 'Curious','Proud','Nervous','Sigh','Gasp','Sleepy','Grumpy','Giddy','Focus','Blush','Doubt','Calm',
 'Halo','Sparkle','Magnet','Ripple','Teleport','Rainbow','Gravity','Pulse','Twinkle','Vortex','Confetti','Bubble bath'
],extras.slice(0,24),['Coffee','Photo','Kite','Watering','Jump rope','Football','Hula hoop','Medal']);
const shapeGroups=[['All',0,100],['New 68',32,100],['Motion',32,44],['Moods',44,56],['Magic',56,68],['Weather',68,76],['Travel',76,84],['Music',84,92],['Play',92,100],['Classic',0,32]];
function shapeAction(n,u,q){
 const f=sin(4*u),b=sin(2.6*u),k=cos(4*u),p=(u%2)/2,lift=sin(PI*p)**2,h=abs(f);
 let front='',back='',angle=0;
 const hue=original[index][1],colors=['#fa6278','#ffac23','#23beb1','#6b69ff','#2f90e7'];
 const ring=(x,y,r,c,o=1,w=4)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="none" stroke="'+c+'" opacity="'+o+'" stroke-width="'+w+'"/>';
 const star=(x,y,r,c)=>'<path fill="'+c+'" stroke="none" transform="translate('+x+' '+y+') scale('+r+')" d="M0-1Q.1-.1 1 0Q.1.1 0 1Q-.1.1-1 0Q-.1-.1 0-1"/>';
 const dot=(x,y,r,c,o=1)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'" stroke="none" opacity="'+o+'"/>';
 switch(n){
 case 32:q.x=111*b;angle=88*b;q.sx=q.sy=.75;q.y=36;break;
 case 33:q.y=35-85*h;q.sx=1.12-.22*h;q.sy=.76+.24*h;break;
 case 34:q.h=6;q.curve=-19;q.w=18;break;
 case 35:q.x=96*b;q.y=18-40*b*b;q.a=34*b;q.sx=q.sy=.76;back='<path d="M0-209L'+q.x+' '+q.y+'" stroke="#8fa2c5" stroke-width="4"/>';break;
 case 36:q.a=21*f;q.sx=1+.1*k;q.sy=1-.1*k;q.dx=8*k;break;
 case 37:q.x=111*sin(2*u);q.y=21*cos(4*u);q.a=-8*cos(2*u);q.sx=q.sy=.81;for(let i=1;i<6;i++)back+=dot(111*sin(2*u-i*.24),21*cos(4*u-i*.48),24-i*3,hue,.45-i*.06);break;
 case 38:q.x=118*Math.asin(.98*sin(4*u))*.7;q.y=55*sin(8*u);q.sx=q.sy=.64;q.a=14*k;break;
 case 39:q.x=105*lift*cos(14*u);q.y=81*lift*sin(14*u);q.sx=q.sy=1-.72*lift;angle=360*lift;break;
 case 40:q.x=77*sin(PI*2*p);q.y=27-72*lift;q.sx=q.sy=.75;angle=-360*ease((p-.14)/.7);break;
 case 41:q.sy=.8+.42*lift;q.sx=1.09-.32*lift;q.y=19-39*lift;q.h=20+17*lift;break;
 case 42:q.sy=1-.57*lift;q.sx=1+.32*lift;q.y=64*lift;q.h=29-24*lift;break;
 case 43:q.x=26*sin(2*u);q.y=-21+27*b;q.a=6*b;for(let i=0;i<3;i++)back+='<ellipse cx="0" cy="139" rx="'+(50+25*i)+'" ry="'+(4+4*i)+'" opacity="'+(.45-i*.1)+'" stroke="'+hue+'" fill="none" stroke-width="2"/>';break;
 case 44:q.a=13*b;q.dx=15*b;q.dy=-8;q.h=31+4*b;front+=dot(112,-99,5,hue)+ '<path d="M99-129q0-22 18-21t4 25q-9 5-9 12" fill="none" stroke="'+hue+'" stroke-width="6"/>';break;
 case 45:q.y=-19;q.a=-5;q.dy=-14;q.sy=1.05;q.h=12;q.curve=-12;for(let j of [-1,1])front+=star(j*126,-60,14+5*b,'#ffaa11');break;
 case 46:q.x=4*sin(44*u);q.dx=12*Math.tanh(4*f);q.h=23;q.m=.21;front+=dot(83,-69+47*p,8,'#59cbff',sin(PI*p));break;
 case 47:q.y=17*lift;q.sy=1-.15*lift;q.h=22-18*lift;q.curve=10*lift;q.m=.46*lift;for(let j=0;j<3;j++)front+=dot(55+89*p,54-j*9-19*p,5+j*3,'#9aaed1',sin(PI*p)*.56);break;
 case 48:q.sx=q.sy=.86+.19*h;q.h=24+15*h;q.w=12+6*h;q.m=.93*h;q.y=-22*h;break;
 case 49:q.h=4+13*(1-lift);q.dy=11*lift;q.a=12*lift;q.m=lift;q.y=21*lift;break;
 case 50:q.slant=-10;q.h=10;q.w=19;q.dy=8;q.a=6*b;q.x=5*sin(16*u);break;
 case 51:q.h=6;q.w=19;q.curve=-21;q.wink=abs(sin(3*u));q.a=13*f;q.y=10-33*h;break;
 case 52:q.h=15;q.dx=15*b;q.dy=5*f;back+=ring(q.dx*9,-100+33*f,16,hue)+dot(q.dx*9,-100+33*f,4,hue);break;
 case 53:q.dy=13;q.dx=-10*b;q.a=10;q.h=13;q.curve=-7;break;
 case 54:q.slant=8*b;q.wink=.65*max(0,f);q.dx=-12;q.a=12*b;q.h=22;break;
 case 55:q.h=4;q.curve=12;q.y=-12+9*b;q.sx=q.sy=.91+.045*b;back+=ring(0,0,131+12*b,hue,.33);break;
 case 56:q.y=11;q.h=6;q.curve=-18;front='<ellipse cy="'+(-131+6*b)+'" rx="59" ry="12" stroke="#fbb125" fill="none" stroke-width="7"/>';break;
 case 57:for(let j=0;j<10;j++)front+=star(142*cos(j*2.4),131*sin(j*2.4),4+12*abs(sin(j+u*4)),colors[j%5]);q.wink=h;break;
 case 58:q.sx=q.sy=.76+.22*lift;for(let j=0;j<14;j++){let v=(p+j/14)%1;back+=dot(202*(1-v)*cos(j*2.4),167*(1-v)*sin(j*2.4),7,colors[j%5],1-v)}break;
 case 59:q.sx=q.sy=.84+.08*f;for(let i=0;i<3;i++){let v=(p+i/3)%1;back+=ring(0,0,88+117*v,hue,1-v)}break;
 case 60:q.sx=.04+.83*abs(k);q.sy=.68+.28*abs(k);q.x=100*Math.tanh(9*k);for(let j of [-1,1])back+=ring(100*j,0,41+19*f,hue,.45);break;
 case 61:q.x=91*sin(2.4*u);q.y=28*b;q.sx=q.sy=.69;for(let j=0;j<5;j++)back+='<path d="M'+q.x+' '+(q.y+j*10-20)+'q-120 -44 -287 0" fill="none" stroke="'+colors[j]+'" stroke-width="11"/>';break;
 case 62:q.y=57*cos(2*PI*p);q.sy=q.sx=.76;angle=180*(ease((p-.19)*7)-ease((p-.72)*7));break;
 case 63:{let beat=sin(PI*min(1,p*5))**2+.65*sin(PI*clamp01((p-.22)*6))**2;q.sx=q.sy=.86+.21*beat;back+=ring(0,0,110+55*beat,hue,1-beat);break}
 case 64:q.wink=h;q.a=-8;front+=star(111,-88,23*h,'#fcaf26')+star(-118,59,16*abs(k),'#f34d8a');break;
 case 65:q.sx=q.sy=.67;angle=16*f;for(let j=0;j<28;j++){let r=88+j*3.1,t=5*u+j*.54;back+=dot(r*cos(t),r*sin(t)*.84,2+j*.22,colors[j%5],.75)}break;
 case 66:q.h=6;q.curve=-18;q.a=8*f;for(let j=0;j<32;j++){let v=(p+j*.179)%1;front+='<rect transform="translate('+(184*sin(j*7)+11*sin(v*9))+' '+(v*355-190)+') rotate('+(j*32+v*360)+')" width="6" height="12" fill="'+colors[j%5]+'" stroke="none" opacity="'+sin(PI*v)+'"/>'}break;
 case 67:q.y=5+14*f;for(let j=0;j<16;j++){let v=(p+j*.23)%1;front+=ring(134*sin(j*8)+15*f,144-205*v,11+j%5*4,'#67c7ef',1-v,3)}break;
 default:{
 const id=n<92?n-8:[84,86,89,90,92,94,95,99][n-92],P=poseAt(index,id,u);
 const sy=P.hip-56+P.drop*.38+P.lean**2/145;
 const [bg,fg]=details(id,u,P,sy);
 let size=id===60?.64:id===68||id===71?.48:id===69?.49:.66;
 q.x=P.x*.89+P.lean*.42;q.y=(sy-49)*.89+15;q.a=P.tilt*.65;q.sx=q.sy=size;q.dx=P.look*.63;q.dy=P.down*.55;
 if(id===68||id===71){q.x=9*f;q.y=12+8*k;q.a=8*f}
 if(id===69){q.x=0;q.y=49+4*f}
 if(id===70||id===72||id===60){q.a=7*sin(u*6);q.y+=8*abs(sin(u*6))}
 if(id===73||id===74||id===75||id===94||id===92){q.y+=64;q.sx=q.sy=.69}
 if(id===62||id===64||id===76||id===80||id===99){q.h=6;q.curve=-16}
 if(id===61||id===63||id===65){q.h=12;q.m=.3}
 if(id>=76&&id<84){q.y+=6*sin(8*u);q.a+=5*sin(5*u)}
 const wrap=art=>'<g transform="translate('+P.x*.89+' 15) scale(.89)" stroke="none" fill="none">'+art+'</g>';
 back=wrap(bg);front=wrap(fg);
 if(id===60){front+=dot(P.x*.89+72,16,8,hue)}
 if(id===66){q.y+=50}
 if(id===72)for(let j of [-1,1])front+=dot(q.x+j*34,54+7*sin(6*u+j*1.6),9,hue);
 if(id===68||id===71)for(let j of [-1,1]){let hand=j===1?P.right:P.left;front+=dot(hand[0]*.89,(sy+hand[1])*.89+15,8,hue)}
 if(id===81||id===90||id===89||id===70)front+=dot((P.shift+P.lean+P.right[0])*.89+P.x*.89,(sy+P.right[1])*.89+15,8,hue);
 }}
 return {front,back,angle};
}

function addChoices(list,people){
 // A still picture of each character (a Girru catalogue thumbnail); no picker buttons inside a player.
 return list.map(([name,color,body,x,y,s,r=0])=>({name,setAttribute(){},svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+(people?'-171 -180 342 348':'-150 -150 300 300')+'" fill="'+color+'" aria-hidden="true">'+body+'<g transform="translate('+x+' '+y+') rotate('+r+') scale('+s+')" fill="'+(people?ink:'white')+'"><ellipse cx="-29" rx="'+(people?10:14)+'" ry="'+(people?17:31)+'"/><ellipse cx="29" rx="'+(people?10:14)+'" ry="'+(people?17:31)+'"/></g></svg>'}));
}
const oldChoices=addChoices(original,false),newChoices=addChoices(figures,true);
const souls=[
 ['Nami','Ocean','#81fff5','#09cfec','#5377ff','#062a49','#03132d'],
 ['Cinder','Embers','#fff2a1','#ff942a','#ff435e','#410e24','#130c24'],
 ['Bramble','Forest','#fff495','#8deb6a','#00ad91','#103e39','#061b26'],
 ['Vesper','Cosmos','#f6ddff','#c797ff','#6780ff','#28184b','#080e29'],
 ['Bit','Code','#ceffbe','#53ffbb','#0097ae','#09322f','#041621']
];
const artLabels=[
 ['Tidal wave','Coral reef','Whale song','Sailboat','Whirlpool'],
 ['Wildfire','Volcano','Firebird','Sparks','Candle'],
 ['Pine hills','Leaf','Mushrooms','Peaks','Waterfall'],
 ['Saturn','Galaxy','Eclipse','Comet','Stars'],
 ['Code rain','Helix','Signal','Wire cube','Tunnel']
];
const collections=[
 'Clockwork|Moon clock|Sand timer|Newton cradle|Gear train|Sundial',
 'Dunes|Night cactus|Sun pyramid|Sand snake|Oasis|Desert arch',
 'Abyss|Jelly veil|Angler|Manta|Nautilus|Sea star',
 'Tiny worlds|Butterfly|Silk web|Glow snail|Dragonfly|Beetle',
 'City|Beacon|Wind farm|Sky bridge|Neon towers|Cable car',
 'Dreams|Lost door|Sky stairs|Ghost key|Sky island|Vortex',
 'Weather|Rainbow|Umbrella|Thunder|Twister|Snowflake',
 'Studio|Pulse keys|Vinyl|Headphones|Bass guitar|Equalizer',
 'Curios|Oracle eye|Heartbeat|Crystal ball|Gemstone|Magnet',
 'Orbit|Rocket|Satellite|Saucer|Moon rover|Meteor belt',
 'Air|Paper dart|Sky lantern|Balloon|Zeppelin|Kite',
 'Carnival|Spinning top|Big wheel|Dice|Pinwheel|Jack box',
 'Midnight|Hot tea|Noodles|Pizza|Popcorn|Ice cream',
 'Infinity|Branching|Ribbon knot|Atom|Bloom spiral|Ripple pool',
 'Cyber|Ghost shell|Laser wolf|Crash mask|XO game|Hacker skull'
];
collections.forEach((v,j)=>{
 const [name,...items]=v.split('|'),h=[36,14,191,302,214,264,172,323,344,215,183,8,26,145,276][j];
 const ink=(off,l)=>'hsl('+((h+off+360)%360)+' 95% '+l+'%)';
 souls.push([name,name,ink(39,85),ink(0,66),ink(-38,64),'hsl('+h+' 54% 13%)','#060d1b']);artLabels.push(items)
});
const plate=document.createElement('canvas'),pen=plate.getContext('2d',{willReadFrequently:true});
plate.width=plate.height=200;
function oddArt(g,id,t,small,hi,mid,lo){
 const c=pen,S=Math.sin,C=Math.cos,P=Math.PI,T=2*P,u=S(t*2),v=C(t*2),b=10*u,r=t%1;
 c.setTransform(.5,0,0,.5,100,100);c.clearRect(-200,-200,400,400);c.lineJoin=c.lineCap='round';
 const ink=(k,w,p)=>{c.lineWidth=w||1;c.fillStyle=c.strokeStyle=['#444','#999','#fff','#000'][k];if(w)c.stroke(p);else c.fill(p)},
 path=(s,k=1,w=0)=>ink(k,w,new Path2D(s)),
 box=(x,y,w,h,k=1)=>{let p=new Path2D;p.rect(x,y,w,h);ink(k,0,p)},
 e=(x,y,a,d=a,k=1,w=0)=>{let p=new Path2D;p.ellipse(x,y,a,d,0,0,T);ink(k,w,p)},
 l=(x,y,X,Y,k=2,w=9)=>path('M'+x+' '+y+'L'+X+' '+Y,k,w),
 at=(x,y,a,fn,s=1,z=s)=>{c.save();c.translate(x,y);c.rotate(a);c.scale(s,z);fn();c.restore()},
 n=(N,f)=>{for(let i=0;i<N;i++)f(i,i/N)},rad=(N,a,f)=>n(N,(i,q)=>at(0,0,a+q*T,()=>f(i,q))),
 trace=(N,fn,k=2,w=9)=>{let p=new Path2D;n(N+1,(i,q)=>p.lineTo(...fn(i/N,i)));ink(k,w,p)},
 sides=f=>[-1,1].forEach(d=>at(0,0,0,f,d,1)),
 rings=(a,d,m)=>n(m,(i,q)=>e(0,0,a*(1-q),d*(1-q),i%3,7)),
 bolt=(x,y)=>at(x,y,0,()=>path('M-8 -55L-38 7H-5L-18 60L37 -14H8L28 -55Z',2)),
 star=(x,y,s,a)=>at(x,y,a,()=>rad(5,0,()=>path('M-24 13L0 -100L24 13Z',2)),s),
 cloud=(x,y)=>at(x,y,0,()=>{e(-55,0,47,37);e(0,-18,55,55,2);e(56,0,48,37);box(-55,-5,110,42)}),
 steam=(y)=>n(3,i=>trace(25,q=>[(i-1)*43+9*S(q*7+t*4+i),y-q*(62+12*S(t*3+i))],i,7)),
 wings=()=>sides(()=>at(63,0,.5*u,()=>{n(4,i=>e(36,-10+i*17,70-i*11,14,2-i%2))})),
 hull=()=>{box(-80,40,160,50);n(3,i=>e(-57+i*57,103,23,23,2,10))};
 const beat=Math.pow(.5+.5*C(3.2*t),5),howl=(1-C(t*2.35))*.5;
 const rain=(k=1)=>n(23,i=>{let q=(hash(i)+t*(.33+.36*hash(i+8)))%1;e((i%2?-1:1)*(83+hash(i+21)*84)+8*S(t*4+i),157-319*q,3+3*q,3+10*q,k)});
 const crown=()=>{path('M-87 -85L-114 -155L-46 -119L0 -179L46 -119L114 -155L87 -85Z',1);l(-81,-96,81,-96,2,7);at(0,-129,t,()=>path('M0 -21L13 0L0 21L-13 0Z',2))};
 const bones=(jaw=0)=>{path('M-100 -18C-112 -157 112 -157 100 -18L89 33L60 46L49 71H-49L-60 46L-89 33Z',2);
 sides(()=>{path('M13 -14L79 -35Q91 19 40 22Q14 19 13 -14Z',3);l(55,30,73,25,0,6)});
 path('M0 10L-17 42H17Z',3);box(-49,54,98,26,3);
 n(6,i=>{box(-46+i*16,53,11,17,2);box(-46+i*16,78+jaw,11,15,1)});
 path('M-62 57L-50 '+(98+jaw)+'L0 '+(114+jaw)+'L50 '+(98+jaw)+'L62 57',1,10)};
 const lens=(x,y,r,a)=>at(x,y,a,()=>{e(0,0,r,r,3);e(0,0,r-4,r-4,1,7);rad(6,0,i=>l(0,r-10,0,r-17,2,5));e(0,0,r*.31+4*beat,r*.31+4*beat,2)});
 const iris=(x,y)=>{e(x,y,14,13,1);e(x,y,6,7,2)};
 const maskJaw=()=>sides(()=>{path('M6 57L77 13L60 90L12 129Z',0);n(4,i=>l(16+12*i,68-7*i,17+12*i,106-10*i,2,6))});
 const flare=(x,y,a)=>at(x,y,a,()=>{l(-18-32*beat,0,18+32*beat,0,2,5);l(0,-6-15*beat,0,6+15*beat,2,5)});
 const fur=()=>sides(()=>{path('M0 -78L57 -85L142 -158L116 -42L156 15L114 7L139 61L91 43L97 104L0 158Z',0);path('M33 -63L117 -124L81 -31L121 23L61 1L0 126L0 -58Z',1);path('M0 -36L91 -21L55 52L0 112Z',3);path('M16 14L83 -13L53 22Z',2);path('M9 49L69 25L32 78L0 101Z',2)});
 const ears=()=>sides(()=>{path('M57 -47L126 -160L117 -22Z',1);path('M84 -54L114 -127L102 -42Z',3)});
 const bolts=()=>sides(()=>trace(12,(q,j)=>[105+q*59+12*S(j*129+Math.floor(t*9)),54-172*q],2,5+5*beat));
 const surge=Math.pow((1+C(t*2.7))*.5,3),lift=S(t*3),pace=t*6;
 const glints=(k=2)=>n(17,i=>{let q=(hash(i)+.5*t)%1;e((i%2?1:-1)*(104+55*hash(i+1))+11*S(4*t+i),163-319*q,3+2*q,4+6*q,k)});
 const stripes=()=>sides(()=>{n(3,i=>at(0,i*26,0,()=>path('M119 -38L63 -15L114 -12Z',3)));path('M19 -104L41 -98L22 -37Z',3)});
 const tiger=(mouth,white=2)=>{sides(()=>{e(91,-85,42,42,1);e(91,-86,26,26,3)});path('M0 -118Q116 -116 116 -23L136 48L89 40L93 84L0 123L-93 84L-89 40L-136 48L-116 -23Q-116 -116 0 -118Z');stripes();path('M-16 -115H16L0 -47Z',3);
 e(0,66+mouth*.5,52,36+mouth*.54,3);e(0,86+mouth,30,10,0);
 sides(()=>{path('M12 -22L90 -54L63 -5L31 5Z',3);l(28,-18,65,-32,white,11);l(49,-28,49,-18,3,6);e(30,46,36,26,white);path('M21 62L42 61L34 89Z',2);n(3,i=>l(51,39+i*9,115,31+i*19,white,5))});path('M-29 21H29L0 46Z',3)};
 const fox=()=>{sides(()=>{path('M0 -81L45 -72L131 -155L108 -35L138 0L104 3L118 37L0 130Z');path('M69 -56L113 -120L93 -27Z',3);path('M0 126Q25 37 121 11L87 64Z',2);path('M18 7L92 -19L47 20Z',3);l(33,8,66,-5,2,6)});path('M-21 73H21L0 95Z',3)};
 const tailFan=(count)=>n(count,(i,q)=>{let a=(i-(count-1)/2)*.53+.12*S(t*3+i);at(0,18,a,()=>{path('M0 0Q-66 -73 -3 -181Q-14 -135 21 -112Q49 -54 0 0Z',i%2);path('M-27 -123L-3 -181L17 -116L0 -93Z',2)},.7+.09*C(i+t*2),.92+.08*C(i+t*2))});
 const scarf=(x,y,d)=>at(x,y,0,()=>{n(2,i=>trace(35,q=>[q*133,q*(34*i-30)+16*q*S(q*9-t*7+i)],i?0:1,16-i*6))},d,1);
 const visor=()=>{path('M-79 -37Q0 -62 79 -37L62 1L0 17L-62 1Z',3);sides(()=>{l(18,-12,56,-23,2,10);e(38,-17,4,6,0)})};
 const armor=()=>{sides(()=>{n(3,i=>at(0,18*i,0,()=>path('M47 54L129 66L156 97L56 80Z',i%2)));l(88,68,106,119,2,6)});path('M-66 59L0 104L66 59L51 138H-51Z',1);path('M-44 77L0 115L44 77',2,9)};
 const helm=(type)=>{path('M-91 -15Q-110 -114 0 -124Q110 -114 91 -15L75 61L0 99L-75 61Z',0);visor();sides(()=>{n(3,i=>at(0,i*21,0,()=>path('M71 -26L103 -33L126 -4L74 -4Z',i%2?1:0)));path('M7 25L72 4L43 62L0 85Z',1);n(3,i=>l(12+i*12,36-i*4,12+i*12,64-i*10,3,6))});path('M-119 -32L-72 -66L0 -81L72 -66L119 -32L0 -52Z',1);
 if(type===0)path('M-142 -158Q0 28 142 -158Q102 -42 0 -44Q-102 -42 -142 -158Z',2);
 if(type===1)sides(()=>path('M0 -54L-32 -66L-132 -169L-91 -76L-14 -41Z',2));
 if(type===2)at(0,-95,t*.55,()=>rad(8,0,()=>path('M0 -9L-11 -26L0 -57L11 -26Z',2)));
 e(0,-70,18,18,0);e(0,-70,9,9,2)};
 const hood=()=>{e(0,-14,99,109,0);path('M-90 -52Q0 -128 90 -52L66 33H-66Z',1);visor();path('M-95 6L0 -4L95 6L61 73L0 103L-61 73Z',0);n(3,i=>l(-62+i*8,18+18*i,50-i*7,9+18*i,1,7))};
 function wildArt(j){
 switch(j){
 case 0:
 at(-55,-27,.13*u,()=>{path('M-108 151Q-35 88 -85 4L-117 -53L-75 -49L-97 -126L-26 -80L-34 -141L18 -74L76 -39L105 13L82 26L14 12L9 49Q57 102 37 153Z');path('M-87 145Q-7 79 -45 -3L-2 16L26 149Z',0);path('M-47 -50L42 -22L-7 -4Z',3);l(-18,-31,17,-22,2,11);e(78,2,8,7,3);at(9,12,.44*surge,()=>path('M0 0L87 25L64 47L-16 29Z',2));n(3,i=>path('M'+(21+21*i)+' 12l14 3l-9 17Z',2))});
 trace(30,q=>[26+q*(51+86*surge),-7+q*12*S(10*q-10*t)],2,8+9*surge);n(74,i=>{let q=(hash(i)+t*1.6)%1;e(30+q*(54+101*surge),-4+15*S(9*q-t*9)+q*42*S(i*29),4+9*(1-q),4+9*(1-q),i%3)});break;
 case 1:at(0,-6+7*lift,.05*v,()=>tiger(40*surge),.91+.14*surge);if(surge>.32)sides(()=>n(2,i=>trace(14,q=>[116+24*i+21*S(P*q),20+84*q],2,6)));break;
 case 2:tailFan(7);at(0,42+b,.12*u,()=>{fox();star(0,-34,.23,t)},.77);break;
 case 3:glints(1);armor();at(0,-10+b*.4,.11*u,()=>helm(0));break;
 case 4:scarf(38,33,1);at(-22+32*u,b,-.14*u,()=>{hood();path('M-91 46L78 62L98 111L-66 81Z');l(-65,58,77,82,2,6);l(-65,-68,12,-86,2,6)});n(6,i=>{let q=(i/6+t*.9)%1;l(-168,95-40*i,-168+57*q,85-40*i,1,6)});break;
 case 5:at(0,b,0,()=>{sides(()=>at(0,0,.32*S(t*4),()=>{path('M0 -26L83 -108L169 -108L133 -63L162 28L103 6L70 63L9 49Z',0);n(3,i=>l(81,-92,149-41*i,19+i*16,1,7))}));trace(40,q=>[45*q*S(7*q+t*3),27+127*q],1,14);e(0,4,34,81);sides(()=>{path('M0 -41L54 -111L37 -39L64 -13L0 31Z',2);l(14,-18,37,-31,3,10)});e(0,23,22,15,0)},.9);break;
 case 6:at(0,-24-34*surge,.07*v,()=>{tiger(13);sides(()=>at(72,92+18*u,0,()=>{e(0,0,49,39,2);n(3,i=>{e(-25+25*i,-7,8,11,0);l(-25+25*i,21,-24+25*i,38+13*surge,2,6)})},1+.21*surge))},.83+.18*surge);break;
 case 7:at(0,b,.13*u,()=>{fox();sides(()=>{path('M18 44L101 12L59 48Z',0);l(21,-47,61,-62,0,9);l(24,-28,51,-37,0,6)});path('M0 -79L16 -45L0 -12L-16 -45Z',2)});n(3,i=>star(144*C(t+i*T/3),123*S(t+i*T/3),.16,t*2));break;
 case 8:scarf(-34,66,-1);armor();at(0,-4+b*.5,-.18*surge,()=>helm(1));sides(()=>l(94,32,129,67+15*u,2,7));break;
 case 9:n(7,i=>{let q=(i/7+t*.41)%1;e(124*C(i*5+t),146-257*q,12+29*q,12+29*q,0,7)});at(0,73*surge,.12*u,()=>{hood();path('M-124 69L0 98L124 69L70 146H-70Z');path('M0 -103L24 -76L0 -52L-24 -76Z',2)},1-.32*surge);break;
 case 10:at(0,12+b*.5,.07*u,()=>{sides(()=>{path('M12 -45L80 -164L83 -87L146 -118L102 -36L158 -23L96 19L65 86L0 134Z',1);path('M0 -61L83 -74L54 -36L109 -47L49 23L0 89Z',0);path('M10 6L80 -29L47 17Z',2);trace(30,q=>[29+q*132,73+24*S(t*4+q*7)],2,7);e(19,58,8,10,3)});path('M0 -123L23 -59L0 -5L-23 -59Z',2);e(0,109,26+7*u,20+6*u,2,7)});break;
 case 11:at(0,b,.07*v,()=>{tiger(9);sides(()=>{path('M17 -26L104 -67L82 -12L24 0Z',0);l(25,-17,76,-38,2,10);l(69,30,102,15,0,8)});l(-98,-66+18*u,98,-66+18*u,2,5)});break;
 case 12:at(0,15,.08*u,()=>{at(-27,4,.34*u,()=>{path('M27 130Q-177 88 -121 -36Q-90 -101 -128 -148Q29 -107 -43 34Q-64 75 27 130Z',1);path('M-121 -36Q-90 -101 -128 -148Q-46 -133 -35 -63L-71 -82L-82 -40Z',2)});e(21,62,61,72);at(48,-45,.16*v,fox,.69);sides(()=>e(34,123,24,13,2))});break;
 case 13:e(0,-12,142,142,1,9);armor();at(0,b*.57,.08*v,()=>helm(2));n(13,i=>{let q=(hash(i)+t*.29)%1;at(141*S(i*45+t*.54),q*328-164,t+i,()=>e(0,0,6,12,2))});break;
 case 14:scarf(-36,38,-1);at(17*u,b*.4,.09*v,()=>{hood();path('M-113 -33L0 -98L113 -33L0 -59Z',2);path('M-101 20L0 -1L101 20L87 57L0 107L-87 57Z',1);sides(()=>{l(19,16,75,31,0,8);l(18,34,62,49,0,7)});star(0,65,.2,t)});n(7,i=>{let q=(hash(i)+t*.69)%1;box(q*340-170,hash(i+24)*266-133,13+22*q,6,i%3)});break;
 }
 }

 const wildIndex=wildSlots.indexOf(id);
 if(wildIndex>=0)wildArt(wildIndex);
 else{
 id=relocated[id]??id;
 switch(id){
 case 1:at(0,b,.055*v,()=>{path('M-108 -12Q-59 -48 -11 -46L41 -103L33 -44L106 -11L161 -64L140 0L163 53L100 19Q18 76 -117 29L-170 4Z');path('M-158 10Q-62 11 109 16Q6 67 -121 27Z',2);path('M-114 9L-61 16L-86 26Z',3);e(-94,-6,9,9,3);e(-95,-9,4,4,2);n(3,i=>l(-47+i*12,-21,-53+i*12,2,0,6));path('M-20 23L32 83L25 20Z',0)});n(11,i=>e(136*S(i*41+t*.42),147-(i*63+54*t)%299,5+i%4,5+i%4,2,4));break;
 case 2:at(-16,b+22,.055*v,()=>{at(99,0,.26*u,()=>path('M-22 -15Q46 -9 76 -62Q86 -17 55 0Q82 9 81 44Q46 20 -24 30Z'));e(-10,1,122,77);path('M-127 19Q-20 92 101 22Q-42 142 -127 19Z',2);e(-77,-8,12,12,3);e(-80,-11,5,5,2);path('M-17 17Q44 21 55 78Q12 67 -17 17Z',0);path('M-127 14Q-84 36 -56 15',3,7);sides(()=>n(14,i=>{let q=(i/14+t*.78)%1;e(72*q,-75-205*q+186*q*q,5-q*3,6,2)}))});break;
 case 9:at(0,b*.5,.05*u,()=>{sides(()=>{path('M0 -87L46 -65L133 -152L114 -17L157 4L126 17L138 45L0 142Z');path('M73 -50L114 -118L94 -27Z',0);path('M0 114Q83 10 143 5L101 59L0 141Z',2);path('M13 25L91 -7Q78 48 27 41Z',3);e(49,25,7,9,2)});path('M-22 83H22L0 107Z',3);path('M0 0Q-48 -57 -7 -115Q-9 -74 16 -89Q37 -59 0 0Z',2)});n(21,i=>{let q=(hash(i)+.51*t)%1;e((i%2?1:-1)*(110+35*q+12*S(t*4+i)),97-247*q,5,10*(1-q)+2,i%3)});break;
 case 11:at(0,b*.5,.12*u,()=>{path('M-131 -132L-56 -92Q0 -112 56 -92L131 -132L110 -37Q126 98 0 147Q-126 98 -110 -37Z',0);sides(()=>{e(55,-12,56,60,1);e(55,-12,45,46,3);e(55,-12,32,31,2);e(55+8*v,-12,18,24,3);e(49+8*v,-20,7,7,2);path('M0 -9L-3 -50L114 -79Z',0);n(3,i=>l(20+i*15,102-i*9,39+i*15,77-i*9,1,7))});path('M-17 31L0 65L17 31Z',2)});break;
 case 19:trace(100,q=>[104*S(8*q+t*.68)*(1-q*.42),140-240*q],0,46);n(27,(i,q)=>{let x=104*S(8*q+t*.68)*(1-q*.42);e(x,140-240*q,18,15,i%3?1:2)});at(60*S(8+t*.68),-86,.12*u,()=>{sides(()=>{path('M26 -16L71 -83L62 -22L103 -34L51 13Z',1);l(25,11,45,2,3,11);trace(19,q=>[21+83*q,36+21*S(6*q+t*3)],2,6)});path('M-57 -28H57L29 37L0 58L-29 37Z',2);sides(()=>{l(14,4,38,-8,3,11);e(12,33,5,6,3)})});break;
 case 107:at(0,b,0,()=>{
 sides(()=>{at(0,0,-.32*u,()=>{n(6,i=>{at(0,0,.135*i,()=>path('M0 41Q74 -2 144 -119Q128 -21 0 59Z',i%3))})});path('M0 17Q59 69 83 145L0 83Z',1)});
 path('M0 151Q-35 22 -21 -65L-44 -99L-3 -86L33 -65L9 -56L23 24Z',2);e(0,-70,5,5,3)
 },.89);break;
 case 25:e(0,0,146,146,0,17);rad(12,0,i=>l(0,-113,0,-134,i%3?1:2,10));[t,t/12].forEach((a,i)=>at(0,0,a,()=>l(0,14,0,i?-74:-106,2-i,13)));e(0,0,15,15,2);break;
 case 26:at(0,0,P*Math.min(1,Math.max(0,(t%5-4))),()=>{let f=Math.min(1,t%5/4);sides(()=>path('M93 -132Q93 -48 8 0Q93 56 93 132',1,12));for(let d of [-1,1])box(-117,132*d-8,234,16,2);path('M0 0L'+(-75*(1-f))+' '+(-110*(1-f))+'h'+150*(1-f)+'Z',2);path('M-83 120L0 '+(120-90*f)+'L83 120Z');n(7,i=>e(0,(i*18+100*t)%120,4,4,2))});break;
 case 27:at(0,b,.085*u,()=>{path('M-156 80L-128 -58Q-117 -111 -57 -82H57Q117 -111 128 -58L156 80Q140 147 73 60H-73Q-140 147 -156 80Z');l(-110,-15,-40,-15,3,23);l(-75,-50,-75,20,3,23);n(4,i=>e(79+32*C(i*P/2),-12+32*S(i*P/2),13,13,i===Math.floor(t*4)%4?2:0));n(2,i=>box(-23+i*29,12,20,11,2));l(-17,-42,17,-42,2,8)});break;
 case 28:[[-60,35,1],[72,-56,.68],[88,70,.46]].forEach(([x,y,s],j)=>at(x,y,(j?-1:1)*t/s,()=>{rad(12,0,()=>box(-12,-99,24,34));e(0,0,70,70,1,25);rad(5,0,()=>l(0,0,0,65,2,12));e(0,0,18,18,0)},s));break;
 case 29:at(0,0,t*.32,()=>{rad(12,0,i=>{l(0,-153,0,-124,2,9);l(16,-146,43,-141,1,6)});e(0,0,115,115,0,11)});n(7,i=>{let f=(i+t*.9)%7/7;at(0,0,3*f+t*.3,()=>{let h=79*f;path('M-'+h+' -'+h+'h'+2*h+'v'+2*h+'h-'+2*h+'Z',i%3,6)})});star(0,0,.21+.06*u,-t);break;
 case 30:e(69,-78,58,58,2);path('M-22 115V-102M-22 10Q-105 15 -105 -42V-62M-22 58Q65 58 65 5V-10',1,35);star(-22,-123,.26,t);trace(40,q=>[340*q-170,116+13*S(7*q+t)],0,19);break;
 case 31:e(0,-60+35*u,91,91,2);path('M-177 110L0 -95L172 110Z');path('M0 -95L-30 110H172Z',0);n(5,i=>l(-40-i*24,-37+32*i,-8-i*5,-37+32*i,2,6));break;
 case 32:trace(100,q=>[130*(1-q*.5)*S(q*14+t*3),130-q*240],1,32);n(19,(i,q)=>e(130*(1-q*.5)*S(q*14+t*3),130-q*240,7,7,2));at(65*S(14+t*3),-110,0,()=>{e(0,0,37,29);e(15,-9,7,7,2);l(33,0,59,5+7*v)});break;
 case 33:e(0,105,155,40,0);n(4,i=>l(-120+i*40+b,93+i*9,-70+i*40+b,93+i*9));path('M-50 86Q-15 0 -41 -61',1,19);at(-41,-61,.09*u,()=>rad(7,0,()=>path('M0 0Q64 -67 120 4Q64 -19 0 0',2)));break;
 case 34:at(0,b,0,()=>{n(11,i=>{let a=i*.36;e(103*S(a),74-100*(1-C(a)),18,18,i%2+1)});at(-53,-113,.35*u,()=>path('M0 -14Q-85 -15 -73 65L-44 35L-25 46Z',2));e(0,70,42,59);sides(()=>{n(3,i=>path('M24 '+(50+i*25)+'l45 -8l19 28',1,9));l(21,48,59,-2,1,14);at(59,-5,.27*u,()=>path('M0 12Q-39 -24 -2 -67L2 -32L26 -57Q44 1 0 12Z',2))})});break;
 case 35:at(0,b,0,()=>{n(9,i=>trace(40,q=>[(i-4)*23+q*19*S(9*q+t*4+i),-4+q*(112+31*C(i))],i%3,8));at(0,0,0,()=>{path('M-122 0C-127 -166 127 -166 122 0Q0 45 -122 0');e(0,1,118,20,2,10);path('M-84 -41Q-61 -93 -22 -93',2,12)},1+.08*u,1-.08*u)});break;
 case 36:at(0,b,0,()=>{path('M-63 2L-163 -67V84Z',0);e(16,18,108,84);path('M127 -7L43 34L128 67Z',3);e(57,-19,14,14,2);path('M-28 -49Q-9 -157 102 -97',1,8);e(109,-92,18+5*u,18+5*u,2)});break;
 case 37:trace(50,q=>[30*q*S(t*4+q*6),q*172],2,10);sides(()=>path('M0 -97Q44 -41 176 '+(-95+60*u)+'Q82 51 0 78Z'));e(0,-12,28,86,2);break;
 case 38:at(0,0,t*.32,()=>{trace(170,q=>[151*q*C(17*q),151*q*S(17*q)],1,19);n(31,(i,q)=>l(151*q*C(17*q),151*q*S(17*q),(151*q+43)*C(17*q+.13),(151*q+43)*S(17*q+.13),2,6))},.87);break;
 case 39:rad(5,t*.29,()=>{path('M-44 0Q-16 -157 0 -160Q18 -149 44 0Z');n(6,i=>e(0,-23-i*20,7+2*S(t*4+i),7,2))});e(0,0,37,37,0);break;
 case 40:sides(()=>at(0,0,0,()=>{path('M0 0C-201 -273 -192 -5 -89 2C-184 90 -59 178 0 0');e(-87,-55,31,34,2,10);e(-74,54,19,19,0);l(0,-32,-41,-115)},.76+.22*S(6*t),1));e(0,0,13,85,2);break;
 case 41:rad(10,.2,()=>l(0,0,0,-165,0,6));n(5,i=>trace(10,q=>[(30+i*27)*C(T*q+.2),(30+i*27)*S(T*q+.2)],1,6));at(44,55*u,0,()=>{e(0,0,19,25,2);sides(()=>n(4,i=>l(0,0,36,(i-1.5)*22)))});break;
 case 42:e(0,79,137,32,1);e(108,43,32,59);n(2,i=>{l(107,5,85+i*59+b,-55);e(85+i*59+b,-55,11,11,2)});e(-29,-8,87,87,0);trace(90,q=>[-29+79*q*C(q*16+t),-8+79*q*S(q*16+t)],2,10);break;
 case 43:at(0,b,0,()=>{sides(()=>[1,-1].forEach(d=>at(0,-29,d*(.37+.2*S(12*t)),()=>e(83,0,81,27,1,12))));n(10,i=>e(0,-93+i*24,18-i*.95,14,2-i%2))});break;
 case 44:sides(()=>n(3,i=>path('M39 '+(i*52-51)+'l72 '+((i-1)*48)+'l27 '+(22*S(t*6+i)),1,11)));e(0,-87,53,42,2);e(0,15,82,107);l(0,-77,0,120,0,10);sides(()=>n(3,i=>e(40,i*51-38,13,13,0)));break;
 case 45:at(0,-77,0,()=>sides(()=>path('M0 0L175 '+(64*u-42)+'v84Z',0)));path('M-54 127L-26 -67H26L54 127Z',2);box(-36,-12,72,37);box(-43,64,86,33);box(-42,-103,84,38);path('M-59 -105L0 -156L59 -105Z',2);break;
 case 46:path('M-72 72L-149 161M72 72L149 161',1,12);n(5,i=>{let f=(i+r)/5;l(-68-76*f,79+f*83,68+76*f,79+f*83,0,7)});at(0,b*.25,0,()=>{path('M-100 91V-67Q-100 -144 0 -144Q100 -144 100 -67V91Z');box(-83,-81,166,77,3);box(-43,-125,86,20,2);l(0,-81,0,0,0,8);sides(()=>{e(61,41,20+3*u,20+3*u,2);l(14,-18,52,-61,0,7)});box(-31,71,62,18,0)});break;
 case 47:sides(()=>{box(81,-98,21,222);path('M0 28Q69 23 92 -91L176 37',2,9);n(5,i=>l(16*i,25-i*i*3,16*i,58,0,6))});box(-177,51,354,15,2);box(320*r-170,28,33,20);break;
 case 48:n(7,i=>{let h=[117,203,158,266,179,222,92][i],x=i*48-164;box(x,130-h,42,h,0);n(2,j=>n(Math.floor(h/27),k=>box(x+6+17*j,142-h+k*26,11,13,S(k*81+i*11+j+t*2)>.4?2:1)))});break;
 case 49:at(0,b,0,()=>{path('M-84 10V-52A84 84 0 0 1 84 -52V10L42 -7L0 12L-42 -7Z',2);sides(()=>e(33,-61,12,16,3));e(0,-28,9,13,3)});path('M-127 53Q0 235 127 53Z');e(0,53,127,23,2,10);n(4,i=>trace(25,q=>[i*21-32+7*S(8*q+4*t),-3+q*63],1,7));l(66,47,146,-57,2,9);l(92,47,171,-46,2,9);break;
 case 50:box(-91,-132,182,268,2);box(-77,-120,154,245,0);n(34,i=>e(hash(i)*136-68,117-(i*37+t*45)%221,3,4,2));at(-77,0,0,()=>{path('M0 -120L148 -84V161L0 125Z');e(123,36,9,9,2)},.53+.42*u,1);break;
 case 51:at(0,0,.1*u,()=>{path('M-117 -3L-130 -139L-48 -81Q0 -99 48 -81L130 -139L117 -3Q153 104 0 123Q-153 104 -117 -3Z',1);sides(()=>{path('M66 -66L110 -106L103 -44Z',0);e(57,-3,36,32,3);e(57,-3,21,24,2);e(57+8*v,-3,8,22,3);n(3,i=>l(77,40+i*12,161,22+i*30,2,5));path('M0 53Q22 76 41 54',3,7)});path('M-15 33H15L0 54Z',3);star(0,-50,.23,t)});break;
 case 52:at(0,b,-.68+.13*u,()=>{e(-82,0,54,54,2,20);l(-28,0,140,0,1,25);box(76,0,18,53,2);box(119,0,21,38,2)});break;
 case 53:at(0,b,0,()=>{path('M-137 0L-50 105L-27 79L0 145L58 53L85 78L137 0Z',0);e(0,0,139,32);box(-37,-67,74,63,2);path('M-60 -61L0 -121L60 -61Z');box(-12,-44,24,39,0);n(3,i=>l(79+i*11,9,79+i*11,91+20*S(6*t+i),2,7))});break;
 case 54:n(6,i=>{let f=((i+t*.68)%6)/6;at(0,0,0,()=>path('M-103 129V-20A103 103 0 0 1 103 -20V129Z',i%3,11),.18+f)});e(0,-21,28,28,2);e(11,-28,24,24,3);n(4,i=>{let q=(i+r)/4;l(-29-77*q,50+95*q,29+77*q,50+95*q,2,7)});break;
 case 55:n(6,i=>path('M-'+(157-i*17)+' 62a'+(157-i*17)+' '+(157-i*17)+' 0 0 1 '+(314-i*34)+' 0',i%3,13));at(-94,b+65,0,()=>cloud(0,0),.64);at(94,65-b,0,()=>cloud(0,0),.64);break;
 case 56:n(35,i=>{let y=(i*41+t*203)%330-165,x=hash(i)*330-165;if(y<-92||Math.abs(x)>136)l(x,y,x-5,y+18,0,5)});at(0,0,.1*u,()=>{path('M0 -118V104Q0 153 46 125V107',2,13);path('M-146 0Q0 -230 146 0Q77 -41 0 0Q-69 -40 -146 0');path('M-49 -14Q0 -207 49 -14Z',2)});break;
 case 57:cloud(b,-68);at(-9,69,.12*u,()=>bolt(0,0),1.25+.21*S(16*t));break;
 case 58:n(16,i=>e((i*3)*S(t*4+i*.22),i*18-139,149-8*i,14,i%3,10));break;
 case 59:rad(6,t*.33,()=>{l(0,0,0,-155);sides(()=>[59,99].forEach(y=>l(0,-y,37,-y-33,1,10)));e(0,-155,9,9,2)});break;
 case 60:n(10,i=>box(-154+31*i,-56,26,161+18*S(t*5+i),2));n(9,i=>{if(i%7!==2&&i%7!==6)box(-135+31*i,-56,19,88,0);if(S(t*5+i)<-.6)e(i*31-140,-105+15*C(t*5+i),10)});break;
 case 61:at(-15,0,t*2,()=>{rings(141,141,10);e(0,0,51);e(0,0,10,10,2);l(35,0,127,0,2,6)});path('M135 -110V20L77 91',2,14);e(135,-110,23);break;
 case 62:path('M-123 33V-4A123 123 0 0 1 123 -4V33',1,21);sides(()=>{box(81,0,58,111,2);box(70,0,19,111,0)});n(7,i=>{let h=12+29*(1+S(t*6+i));l(16*i-48,48-h,16*i-48,48+h,1,8)});break;
 case 63:at(0,b,.59,()=>{e(0,84,80,74);e(0,18,58,61);box(-14,-144,28,180,2);box(-24,-169,48,57);e(0,51,32,32,0);box(-36,102,72,12,2);l(0,-114,2*u,105,2,6)});break;
 case 64:at(0,b*.5,0,()=>{box(-152,-101,304,202,0);box(-141,-90,282,180,3);sides(()=>{e(78,-16,53,53,1,9);e(78,-16,26,26,2,10);e(78+39*C(t*4),-16+39*S(t*4),7,7,2);n(4,i=>box(37+26*i,54,18,19,i%2+1))});l(0,-61,0,66,1,6);box(-14,38*u,28,15,2)});break;
 case 65:at(0,0,0,()=>{path('M-163 0Q0 -178 163 0Q0 178 -163 0Z',2,13);e(64*S(t),0,59);e(64*S(t),0,33,33,3);e(64*S(t)+13,-15,12,12,2)},1,.14+.86*Math.min(1,6*Math.abs(S(t))));break;
 case 66:at(0,0,0,()=>path('M0 137C-248 -35 -83 -188 0 -81C83 -188 248 -35 0 137'),.9+.13*Math.pow(C(t*4),8));path('M-161 0H-42L-17 -55L13 57L39 0H161',2,10);e(r*322-161,0,10,10,2);break;
 case 67:e(0,-22,114,114,1,13);box(-91,92,182,18,2);box(-112,121,224,18);n(12,i=>star(76*C(i*4+t),-22+65*S(i*9+2*t),.12+.05*C(i+t),t));break;
 case 68:at(0,b,0,()=>{path('M-152 -40L-83 -113H83L152 -40L0 136Z');path('M-152 -40H152M0 136L-65 -40L0 -113L65 -40Z',2,10);path('M-65 -40H65L0 136Z',0);star(109,-83,.26+.1*u,t)});break;
 case 69:at(0,b,.08*u,()=>{path('M-133 -137L-67 -94L0 -113L67 -94L133 -137L113 18L60 112L0 146L-60 112L-113 18Z',0);sides(()=>{path('M8 -19L117 -76L75 1L41 9Z',2);path('M12 37L92 4L42 106L28 79Z',1);n(3,i=>l(21+i*12,51,29+i*12,88-i*14,3,6));l(18,-78,91,-99,1,10)});path('M0 -87L18 -56L0 0L-18 -56Z',2)});n(3,i=>{let q=(i/3+t*.42)%1;e(45*S(i*19),89+76*q,6,11,2)});break;
 case 70:at(0,b,.36,()=>{sides(()=>path('M-31 13L-75 87L0 59Z'));path('M0 -149Q65 -72 37 61H-37Q-65 -72 0 -149Z',2);e(0,-37,24,24,0);path('M-26 72L0 '+(143+14*S(t*14))+'L26 72Z')});break;
 case 71:at(0,0,.45*u,()=>{box(-43,-45,86,90,2);sides(()=>{box(54,-47,104,94,0);n(4,i=>l(61+30*i,-42,61+30*i,42,1,6));l(55,0,157,0)});path('M-53 -114Q0 -17 53 -114Z');l(0,-84,0,-38)});break;
 case 72:at(0,b,.1*v,()=>{path('M-41 0L-110 142H110L41 0Z',0);e(0,-42,73,71);e(0,-9,148,41,2);n(7,i=>e((i*40+t*78)%280-140,-9,10,10,0))});break;
 case 73:at(0,b*.3,0,()=>{hull();box(-57,-29,95,71,2);l(-23,-28,-23,-101);at(-23,-103,.4*u,()=>path('M-62 -23Q0 76 62 -23Z'));n(3,i=>at(-57+i*57,103,t*3,()=>l(-16,0,16,0,1,7)))});break;
 case 74:at(0,0,-.32,()=>{n(6,i=>{let k=i*4;path('M-175 2Q-101 -2 -94 -42C-66 -'+(137-k)+' 66 -'+(137-k)+' 94 -42Q101 -2 175 2',i%3,6)});e(0,0,72,72,3);path('M-84 3Q0 158 84 3',0,8);n(5,i=>trace(60,q=>[(q-.5)*353,(9+6*i)*S(P*q)+4*S(6*q+t+i)],i%3,6));n(21,i=>{let q=(i/21+t*.45)%1;e(349*q-174,16*S(q*P)+3*S(i),7,4,2)})});break;
 case 75:rain();at(0,9+b*.46,.05*u,()=>{sides(()=>{path('M-21 -10Q-165 -21 -126 -154Q-92 -65 -21 -85Z',1);path('M-40 -53Q-121 -49 -119 -113',2,7)});bones(24*beat);sides(()=>{iris(48,-6);flare(48,-7,-.14);l(72,41,95,84,1,8)});path('M-25 -92L0 -72L-8 -55L12 -37',0,8)});break;
 case 76:at(0,b*.66,.08*v,()=>{e(0,-8,139,139,0,9);rad(16,t*.44,i=>box(-5,-160,10,i%2?17:30,1));bones(13*howl);lens(49,-7,42,t*2);path('M-72 -23L-31 10M-72 10L-31 -23',1,10);n(3,i=>l(-122,42+i*19,-81,42+i*19,2,6));l(-112,-63,-112,-120,2,7);e(-112,-124,9+4*u,9+4*u,1)});break;
 case 77:at(0,21+b*.5,.05*u,()=>{sides(()=>{n(4,i=>at(61,-28+i*26,-.47+i*.26,()=>path('M0 0L118 -34L80 8L0 24Z',i%2?1:0),.88+.09*v))});bones(14*beat);at(0,-6-12*howl,0,crown,.92);sides(()=>{star(48,-6,.2+.06*v,t);l(78,39,92,95,1,7)})},.92);break;
 case 78:at(0,b,.08*u,()=>{sides(()=>{path('M43 -45Q161 -46 151 94L105 61L119 140L63 88Z',1);n(3,i=>l(86+i*14,25,99+i*14,64,0,6))});bones(18*howl);sides(()=>iris(46,-6));path('M-129 -36Q-90 -132 0 -138Q90 -132 129 -36Q0 -90 -129 -36Z',0);l(-135,-42,135,-42,1,12);n(7,i=>l(-86+i*28,-61,-79+i*28,-80-21*C(i-3),2,7));e(0,-101,14+5*u,14+5*u,2);path('M-71 19L-29 8L-49 42Z',3)});break;
 case 79:at(0,b*.55,0,()=>{rad(18,t*.37,i=>{let h=124+37*Math.abs(S(i*71+t*3));path('M-14 -108L0 -'+h+'L14 -108Z',i%2)});bones(20*howl);sides(()=>{e(46,-7,13+5*v,13+5*v,1,7);l(23,-46,61,-66,0,7)});star(0,-70,.23,t)});break;
 case 80:at(0,b*.35,-.06*v,()=>{fur();sides(()=>{l(13,0,85,-24,0,8);flare(46,8,-.25);l(79,35,107,65,2,7)});path('M-27 69H27L0 94Z',0);path('M-24 99L0 '+(115+29*beat)+'L24 99Z',3);sides(()=>path('M9 99H20L14 119Z',2))});if(beat>.25)bolts();break;
 case 81:e(29,-35,119,119,2);e(67,-57,94,94,0);at(-18,20,-.35*howl,()=>{path('M-124 123L-110 41L-144 58L-114 -10L-145 -13L-98 -68L-108 -147L-51 -97L-16 -108L-5 -62L119 -101L134 -71L73 -17L33 23L60 102L13 78L-8 134Z',3);path('M-123 89L-73 31L-126 43L-85 -19L-126 -18L-77 -62L-95 -126L-52 -83L-25 -93L-7 -49L113 -86L105 -70L24 -24L-7 46L-43 96L-42 55Z',1);path('M-61 -46L-16 -37L-44 -29Z',3);l(-47,-38,-27,-38,2,6);at(16,-9,.45*howl,()=>path('M0 0L95 -42L76 -8L6 25Z',1));e(115,-85,14,12,3)},.88);n(3,i=>{let q=(t*.83+i/3)%1;l(104+51*q,-94+24*q,112+51*q,-109+26*q,2,5)});break;
 case 82:at(0,b*.45,0,()=>{ears();sides(()=>{at(0,-4,.15*howl,()=>{path('M0 -88L97 -71L121 -10L150 23L91 31L130 75L47 63L0 150Z',0);path('M0 -66L93 -43L62 -5L22 19Z',1);path('M17 3L97 -25L69 12L27 25Z',2);l(29,38,96,23,1,8);l(39,51,79,47,1,7)});});path('M0 -81L23 -13L0 32L-23 -13Z',2);path('M-30 68H30L0 90Z',2);maskJaw()});break;
 case 83:at(0,b,.09*u,()=>{fur();path('M-127 -29Q0 -68 127 -29L95 28L-95 28Z',3);l(-104,-18,104,-18,1,8);l(-94,20,94,20,1,7);n(11,i=>l(-83+i*16,-9,-90+i*16,11,Math.abs(i-5-4*u)<1.5?2:0,9));sides(()=>{box(113,-31,25,73,2);l(123,-27,146,-87,1,6)});path('M-24 68H24L0 96Z',3)});break;
 case 84:rain(2);at(0,b*.42,.09*u,()=>{ears();path('M-97 -64Q0 -143 97 -64L121 48L78 15L87 79L0 141L-87 79L-78 15L-121 48Z',2);sides(()=>{path('M18 5L102 -47L67 14L33 30Z',3);l(31,11,65,-10,1,7);path('M11 70L83 31L45 81Z',1);n(3,i=>l(24+i*17,-39,33+i*17,-63,0,7))});path('M-21 56H21L0 83Z',3);star(0,-61,.21+.06*u,t)});break;
 case 85:at(0,b*.43,.08*u,()=>{sides(()=>{path('M0 -88L72 -100L78 -171L128 -55L99 27L68 95L0 152Z',1);path('M15 5L102 -39L83 11L33 38Z',3);l(32,13,72,-3,2,8);path('M35 44L99 22L58 79Z',2);l(43,-48,86,-70,0,9)});path('M0 -103L26 -50L0 11L-26 -50Z',2);at(0,77+15*howl,0,()=>{path('M-54 -5L0 26L54 -5L0 53Z',3);sides(()=>path('M21 7L42 -5L30 32Z',2))})});break;
 case 86:at(0,b,.06*u,()=>{path('M-117 -49Q-83 -160 0 -151Q83 -160 117 -49L87 77L0 149L-87 77Z',0);path('M-99 -51Q0 -144 99 -51L82 -3Q0 41 -82 -3Z',3);sides(()=>{lens(48,-35,44,t);l(73,24,109,66,2,8);at(79,78,.4,()=>{box(-28,-26,56,60,1);n(4,i=>l(-21,-14+i*12,21,-14+i*12,3,6))})});e(0,66,46,46,3);at(0,66,t*2,()=>rad(6,0,i=>path('M0 0L-8 -36L18 -24Z',i%2+1)));e(0,66,10,10,0)});break;
 case 87:at(0,b*.65,.1*v,()=>{sides(()=>{at(0,0,.13*howl,()=>{path('M0 -110L59 -106L137 -63L116 39L78 91L0 151Z',1);path('M16 -24L89 -55L73 7L34 16Z',3);l(26,-13,70,-31,2,7);path('M10 60L90 9L62 74L8 124Z',0)});l(47,22,95,5,2,6)});lens(0,-80,35,t*3);maskJaw()});break;
 case 88:at(0,b*.7,.08*v,()=>{path('M-117 -37Q-103 -151 0 -150Q103 -151 117 -37L99 66L0 150L-99 66Z',0);path('M-95 -38Q0 -89 95 -38L88 36L0 118L-88 36Z',3);sides(()=>{n(3,i=>l(21+i*18,-5,36+i*18,-36+6*S(t*5+i),2,8));l(77,-79,55,-98,1,7)});n(9,i=>{let x=(i-4)*15,h=13+27*Math.abs(S(i*.75+t*5));l(x,32-8*C(i)-h*.32,x,36+h,1,8)});l(-92,-59,92,-59,2,6)});break;
 case 89:at(0,b*.4,.04*u,()=>{sides(()=>{path('M0 -117Q114 -127 114 -26L82 81L0 148Z',2);path('M9 -38L93 -57Q92 20 24 11Z',3);e(49+9*v,-16,10,14,1);path('M28 34L88 7L60 71Z',0)});path('M-45 67Q0 45 45 67Q0 '+(99+43*howl)+' -45 67Z',3);path('M-22 -110L12 -78L-8 -56L12 -19L0 12',0,8);at(0,-115,-.24*t,()=>rad(7,0,i=>e(0,36,7,7,1)))});
 n(2,i=>{let q=(t*.35+i*.5)%1;e((i?1:-1)*51,11+85*q,5,9,1)});break;
 case 90:function twig(h,d){l(0,0,0,-h,d%3,d*2+3);if(d)sides(()=>at(0,-h,.47+.14*S(t+d),()=>twig(h*.69,d-1)))}at(0,141,0,()=>twig(97,5));break;
 case 91:trace(220,q=>{let a=T*q;return[54*(S(a+t)+2*S(2*a)),54*(C(a+t)-2*C(2*a))]},1,19);trace(220,q=>[104*C(q*3*T+t),103*S(q*T)],2,7);break;
 case 92:rad(3,t*.21,i=>{e(0,0,152,52,1,8);e(152*C(t*3+i),52*S(t*3+i),15,15,2)});e(0,0,24,24,2);break;
 case 93:n(184,(i,q)=>{let a=i*2.4+t,d=154*Math.sqrt(q);e(d*C(a),d*S(a),4+q*5,5+q*5,Math.floor(q*9+t)%3)});break;
 case 94:at(0,61,0,()=>{sides(()=>n(4,i=>at(0,0,i*(.38+.081*u),()=>{path('M0 0Q-77 -71 0 -175Q77 -71 0 0Z',i%3);path('M0 -10Q-59 -73 0 -171',2,6)})));e(0,12,131,18,1,8)});n(3,i=>e(0,99+i*18,53+14*i+11*S(3*t+i),8,i%3,6));break;
 case 95:
 at(0,b*.7,0,()=>{
 path('M-141 -99Q-141 -120 -120 -120H120Q141 -120 141 -99V79Q141 105 115 105H-115Q-141 105 -141 79Z',0,13);
 l(-135,-80,135,-80,1,7);n(3,i=>e(-110+i*22,-100,6,6,2));box(-49,111,98,21,0);box(-81,132,162,9,1);
 path('M-93 -34L-52 0L-93 34',2,14);if(S(t*5)>-.3)box(-34,29,53,11,1);
 n(7,i=>{let y=79-(i*34+t*43)%137;e(59+16*S(i*7),y,4,5,i%3)});
 });break;
 case 96:
 at(0,b*.45,0,()=>{
 sides(()=>{path('M0 -77L58 -97L137 -156L115 -34L151 9L111 3L133 56L84 42L88 91L0 150Z',0);
 path('M0 -74L57 -54L116 -126L87 -18L126 19L77 8L0 135Z',1);
 path('M0 -46L41 -21L98 -38L72 25L35 53L0 104Z',3);
 path('M14 15L86 -18L55 19Z',2);l(12,66,55,27,2,9);l(47,76,76,45,2,7);
 path('M20 -65L46 -65L69 -93L54 -52Z',2)});
 path('M0 -74L16 -19L0 52L-16 -19Z',2);path('M-24 69H24L0 94Z',1);
 l(-114,12+u*19,114,12+u*19,1,5)
 });break;
 case 97:
 at(0,b,.08*u,()=>{
 path('M-138 -36Q-131 -141 0 -141Q131 -141 138 -36L124 61L61 128H-61L-124 61Z',1);
 path('M-118 -37L-77 -85L0 -66L77 -85L118 -37L98 44L0 105L-98 44Z',3);
 sides(()=>{path('M-118 -51L-78 -108L-26 -97',2,9);n(3,i=>l(81+i*12,77-i*12,62+i*15,99-i*13,0,8))});
 path('M-85 -36L-29 17M-85 17L-29 -36',2,14);e(54,-10,31,31,2,13);
 path('M-59 46Q0 90 59 46',1,12);n(5,i=>l(-40+20*i,47+12*S(i*.8),-40+20*i,66+12*S(i*.8),2,7));
 if(v>.8)box(-133,-15,266,8,0)
 });break;
 case 98:{
 sides(()=>{l(51,-146,51,146,0,9);l(-146,51,146,51,0,9)});l(-146,-51,146,-51,0,9);
 let z=t*1.7%9;
 [0,1,4,2,5,3,8].forEach((cell,j)=>{if(z<j)return;at(cell%3*101-101,Math.floor(cell/3)*101-101,0,()=>{
 if(j%2)e(0,0,32,32,1,12);else path('M-29 -29L29 29M29 -29L-29 29',2,13)
 },Math.min(1,(z-j)*3))});if(z>7){let end=-142+284*Math.min(1,(z-7)*2);l(-142,-142,end,end,1,8)}break}
 case 99:
 n(23,i=>{let x=i*15-165,y=(hash(i)*360+t*(50+hash(i+1)*88))%360-180;l(x,y,x,y+14,0,5)});
 at(0,b*.43,0,()=>{
 path('M-144 112L-130 -29Q-117 -151 0 -164Q117 -151 130 -29L144 112L64 159L0 139L-64 159Z',0);
 path('M-133 104L-94 -54L0 -126L94 -54L133 104L62 142L0 124L-62 142Z',3);
 path('M-96 7Q-114 -100 0 -101Q114 -100 96 7L77 43L49 51L48 94L30 110H-30L-48 94L-49 51L-77 43Z',2);
 sides(()=>{path('M13 0L78 -28Q83 24 33 29Z',3);l(31,7,60,-4,1,8);l(17,68,17,108,3,8);l(35,63,35,99,3,7);path('M-5 -92L15 -59L4 -48L17 -33',0,6)});
 path('M0 17L-16 46H16Z',3);l(-49,62,49,62,3,9);l(0,66,0,110,3,7);
 if(S(4*t)>.76)box(-117,Math.floor(t*59)%108-64,239,6,1)
 });break;
 }
 switch(id){
 case 25:at(0,0,t*3,()=>l(0,13,0,-118,1,6));e(0,0,9,9,2);break;
 case 26:n(4,i=>e(-15+10*i,100-13*S(i+4*t),4,4,2));break;
 case 28:n(3,i=>e([-60,72,88][i],[35,-56,70][i],8,8,2));break;
 case 30:n(7,i=>l(-31,81-i*25,-13,74-i*25,2,5));n(3,i=>trace(25,q=>[q*270-135,136+i*12+7*S(q*9+t+i)],1,5));break;
 case 31:n(3,i=>trace(38,q=>[312*q-156,120+i*13+7*S(8*q+t+i)],i,6));star(0,-95,.13+.06*u,t);break;
 case 32:at(65*S(14+t*3),-110,0,()=>{e(-8,-9,6,7,2);l(55,4,71,-4+6*u,2,5);l(55,4,71,13+6*u,2,5)});break;
 case 33:n(3,i=>e(-34+11*i,-48+6*i,10,10,0));n(2,i=>e(68,96,24+14*i+8*u,7+i*10,2,5));break;
 case 35:n(7,i=>e((i-3)*26,b-31-16*C(i-3),6,7,2));n(7,i=>e((i%2?1:-1)*(136+11*S(t+i)),140-(t*45+i*84)%290,6+i%4,7+i%4,2,4));break;
 case 36:at(0,b,0,()=>{n(4,i=>path('M'+(60+14*i)+' '+(27-7*i)+'l11 1l-5 14Z',2));e(57,-19,7,7,3);e(109,-92,30+6*u,30+6*u,2,5)});break;
 case 37:sides(()=>{e(39,-54,8,8,2);n(3,i=>l(34,2+i*11,60,-11+i*11,0,6))});break;
 case 38:e(0,0,21,21,2,7);break;
 case 39:rad(5,t*.29,()=>n(4,i=>e(15,-27-i*17,4,4,0)));e(0,0,16+4*u,16+4*u,2,6);break;
 case 40:sides(()=>at(0,0,0,()=>n(5,i=>e(-115+i*13,-12+i*4,5,5,2)),.76+.22*S(6*t),1));break;
 case 41:l(44,-149,44,55*u,2,5);n(8,i=>e(92*C(i*2.5),92*S(i*2.5),4+2*S(t+i),5,2));break;
 case 42:n(2,i=>e(85+i*59+b,-55,5,5,3));trace(33,q=>[265*q-136,118+5*S(q*20-t*4)],2,6);break;
 case 43:at(0,b,0,()=>sides(()=>{e(15,-98,13,14,1);e(17,-101,5,5,2)}));break;
 case 44:sides(()=>{e(24,-96,11,11,3);e(24,-98,5,5,2);l(25,-119,51+6*u,-153,2,7)});break;
 case 45:e(0,-81,14+4*v,14+4*v,2);n(3,i=>trace(36,q=>[333*q-166,131+13*i+6*S(17*q+t*3+i)],1,5));break;
 case 47:box(320*r-161,32,12,9,0);n(3,i=>trace(30,q=>[316*q-158,125+12*i+5*S(q*18+t*2+i)],1,5));break;
 case 48:l(0,-128,0,-165,1,7);e(0,-165,5+3*u,5+3*u,2);l(-150+300*r,-72,-123+300*r,-82,2,5);break;
 case 50:n(4,i=>{let q=(i+t)%4/4;l(-84-75*q,130+q*43,84+75*q,130+q*43,1,5)});break;
 case 52:at(0,b,-.68+.13*u,()=>{star(-81,0,.26,t);l(-18,-5,133,-5,2,5)});break;
 case 53:at(0,b,0,()=>{l(18,-91,18,-143,2,6);path('M19 -143l'+(36+b)+' 12l-'+(36+b)+' 12Z',2);e(-90,-2,9,9,2)});break;
 case 55:n(5,i=>star(124*C(i*.7+t*.2),-10-126*Math.abs(S(i*.7+t*.2)),.09+.05*S(t*3+i),t));break;
 case 56:at(0,0,.1*u,()=>sides(()=>path('M0 -114Q65 -75 59 -19',0,7)));break;
 case 57:n(8,i=>{let y=(i*41+152*t)%119;l(i%2?-82:82,y,i%2?-88:76,y+14,1,6)});break;
 case 58:n(9,i=>{let a=i+t*4;e((130+9*S(i))*C(a),100-i*26+21*S(a),6,5,2)});break;
 case 59:e(0,0,31+6*u,31+6*u,2,7);rad(6,t*.33,()=>e(37,-92,6,6,2));break;
 case 60:n(3,i=>{let q=(t*.6+i/3)%1;at(-112+105*i+12*S(t+i),-80-q*72,.17,()=>{e(0,0,10,7,2);l(7,0,7,-24,2,5)})});break;
 case 61:at(-15,0,t*2,()=>{e(0,0,14,14,3);n(3,i=>l(57+i*16,-24,68+i*16,-34,2,5))});break;
 case 62:sides(()=>{n(4,i=>box(95,21+i*20,24,7,0));e(107,99,5+3*u,5,1)});break;
 case 63:at(0,b,.59,()=>{n(6,i=>l(-12,-99+17*i,12,-99+17*i,0,5));sides(()=>l(7,-109,7+2*u,105,2,4))});break;
 case 65:at(0,0,0,()=>at(64*S(t),0,0,()=>rad(12,t*.4,()=>l(0,37,0,51,2,5))),1,.14+.86*Math.min(1,6*Math.abs(S(t))));break;
 case 66:e(0,0,135+35*r,144+30*r,0,4);break;
 case 67:path('M-87 -30Q-73 -96 -21 -108',2,9);star(0,-22,.3+.11*u,t*.6);break;
 case 68:at(0,b,0,()=>{l(-83,-113,-65,-40,2,6);l(83,-113,65,-40,2,6);star(-94,-43,.14+.09*v,-t)});break;
 case 70:at(0,b,.36,()=>{e(0,-37,17,17,1);e(-6,-44,6,6,2);n(4,i=>e((i-2)*14,82+(t*97+i*14)%69,5,8,2))});break;
 case 71:at(0,0,.45*u,()=>{e(0,0,22,22,0);n(3,i=>e(0,-121,17+i*15+7*u,9+8*i,1,5))});break;
 case 72:at(0,b,.1*v,()=>n(4,i=>{let q=(i/4-t*.36+1000)%1;e(0,34+97*q,24+64*q,8,1,5)}));break;
 case 73:at(0,b*.3,0,()=>{box(-43,-14,44,26,0);e(17,0,9,9,1);n(6,i=>e((i*57+320-80*t%320)%320-160,139+i%3*8,6,4,1))});break;
 case 90:n(18,i=>{let q=(i/18+t*.16)%1;e(130*S(i*14)+12*S(t*2+i),-97+q*238,5,7,2)});break;
 case 91:e(54*(S(t)+2*S(0)),54*(C(t)-2),12,12,2);break;
 case 92:e(0,0,34+6*u,34+6*u,1,6);break;
 case 93:star(0,0,.27+.07*u,-t);break;
 case 95:n(4,i=>box(-31+i*17,58+b*.7,11,5+20*Math.abs(S(t*4+i)),1));break;
 case 96:sides(()=>{l(18,21+b*.45,52,10+b*.45,2,6);l(55,74+b*.45,85,40+b*.45,2,5)});break;
 case 97:at(0,b,.08*u,()=>{e(54,-10,11+4*u,11+4*u,1);n(3,i=>l(-21+i*20,-109,-13+i*20,-96,2,6))});break;
 case 99:at(0,b*.43,0,()=>sides(()=>{e(42+5*v,2,6,6,2);l(87,64,68,106,1,6);l(108,43,86,111,1,5)}));break;
 }
 if(id>=75&&id<=89){
 const burst=(t*.42+id*.17)%1,shock=Math.sin(P*burst)**8;
 switch(id){
 case 75:sides(()=>n(5,i=>{let q=(i*.2+t*.94)%1;trace(10,h=>[81+49*q+13*S(h*5+t*6+i),70-174*q-52*h],i%2,5+3*(1-q))}));break;
 case 76:at(49,b*.66-7,t*1.6,()=>{l(0,0,96,0,1,6);e(95,0,8,8,2)});break;
 case 77:sides(()=>n(3,i=>star(101+30*i,14+36*S(i+t*3),.12+.05*C(i+4*t),-t)));break;
 case 78:at(0,b,.08*u,()=>{path('M-51 -103Q0 -165 51 -103Q0 -66 -51 -103Z',3);e(23*u,-109,12,16,2)});break;
 case 79:rad(9,-t*.47,i=>e(0,146+21*S(4*t+i),6,9,2));break;
 case 80:at(0,0,0,()=>{sides(()=>trace(9,(q,i)=>[41+105*q,9-32*q+7*S(i*65+t*16)],2,6))},.45+.55*beat);break;
 case 81:n(3,i=>{let q=(i/3+t*.81)%1;trace(16,h=>[83+82*q+19*S(h*P),-137+86*h],1,6)});break;
 case 82:sides(()=>at(79,24,-.38*howl,()=>{path('M0 0L45 22L57 89L19 51Z',1);l(14,22,44,55,2,6)}));break;
 case 83:at(0,b,.09*u,()=>{l(-154,-11,154,-11,0,4);flare(76*u,-6,0)});break;
 case 84:sides(()=>n(3,i=>{let q=(t*.53+i/3)%1;trace(12,h=>[96+q*65+12*S(t*3+h*4),100-125*q-52*h],i,6)}));break;
 case 85:at(0,b*.43,.08*u,()=>{sides(()=>{l(74,61,104+26*howl,100-13*howl,1,9);path('M43 40L68 32L47 '+(67+22*howl)+'Z',2)})});break;
 case 86:sides(()=>n(3,i=>{let q=(i/3+t*.64)%1;e(91+q*65,76+q*51,6+12*q,5+11*q,1,5)}));break;
 case 87:at(0,b*.65,.1*v,()=>{e(0,-80,45+22*shock,45+22*shock,1,5);l(0,-80,119*u,-158+38*howl,2,6);star(119*u,-158+38*howl,.16,t*3)});break;
 case 88:sides(()=>n(5,i=>{let h=11+31*Math.abs(S(i*.94+t*5));l(118+i*13,-h,118+i*13,h,i%2+1,7)}));break;
 case 89:sides(()=>at(0,b*.4,.04*u,()=>{path('M57 21L108 8L'+(105+55*shock)+' '+(54+23*shock)+'L65 67Z',0);l(70,33,96+44*shock,49+15*shock,2,7)}));break;
 }
 }
 }
 const pixels=c.getImageData(0,0,200,200).data,dx=small?6:4,dy=small?8:6;
 g.font='bold '+(small?11:8.3)+'px monospace';
 const ramp='.:+*xo%#@',colors=[lo,mid,hi];
 for(let y=dy/2;y<400;y+=dy)for(let x=dx/2;x<400;x+=dx){
 let p=4*(Math.floor(y/2)*200+Math.floor(x/2)),a=pixels[p+3],k=pixels[p];if(a<42||k<12)continue;
 let f=hash(x*173+y*571+id),shade=.52+.17*S(.026*x+.035*y+t*1.7)+.22*f+.09*C(y*.19-t);
 let gx=(pixels[p+8]||0)-(pixels[p-8]||0),gy=(pixels[p+1600]||0)-(pixels[p-1600]||0),edge=Math.abs(gx)+Math.abs(gy)>73,gleam=.5+.5*C((x+y)*.031-2*t);
 g.fillStyle=colors[edge&&k>=100&&f>.38||k>200||gleam>.992&&k>100&&id!==51&&id!==83?2:k>100||edge?1:0];g.globalAlpha=(a/255)*(.81+shade*.19);
 if(edge&&k>100&&a>100){g.fillText(Math.abs(gx)>Math.abs(gy)*2?'|':Math.abs(gy)>Math.abs(gx)*2?'=':gx*gy>0?'/':String.fromCharCode(92),x,y);continue}
 g.fillText((id===99||id===76||id===83)&&k<100?(f>.5?'1':'0'):ramp[Math.min(8,Math.floor(2+shade*5+k/110))],x,y)
 }
 g.globalAlpha=1
}

souls[19]=['Cyber','Cyber','#c1ffeb','#33ff9b','#14879f','#052524','#030c16'];
const customInk={
 9:['#fff3be','#ffab36','#f5423d'],11:['#fff59d','#4ce4b5','#388fc6'],
 19:['#ffffdb','#65efff','#9361ff'],29:['#fff1c8','#f59c4f','#ea506f'],
 34:['#fff29f','#ff9049','#fa535c'],46:['#edffff','#65dcff','#687bff'],
 51:['#fff8a4','#d199ff','#765aff'],54:['#fff6b8','#56efed','#8e5aff'],
 55:['#ffda79','#f788cf','#56b3ff'],64:['#fff4bf','#ff77ce','#45d6ff'],
 69:['#ffeda1','#fa557d','#ad55ff'],74:['#fff6b0','#ff9e38','#e0474e'],
 83:['#fff3b7','#fc677d','#51afff'],87:['#fffbc1','#ffa346','#ff6258'],
 94:['#fff7b2','#75faaa','#399ecc']
};
const revisedArt={"1": "Reef shark", "2": "Whale song", "9": "Flame fox", "11": "Night owl", "19": "Star dragon", "29": "Time portal", "34": "Scorpion", "46": "Night train", "51": "Dream cat", "54": "Dream gate", "64": "Mix deck", "69": "Venom mask", "74": "Black hole", "83": "Arcade pad", "87": "Ramen ghost", "94": "Cyber lotus"};
for(const [j,label] of Object.entries(revisedArt))artLabels[Math.floor(j/5)][j%5]=label;
artLabels[5][2]='Arcade pad';artLabels[9][4]='Ramen ghost';
customInk[27]=customInk[83];customInk[49]=customInk[87];
const nightSets=[
 ['Skulls','Inferno|Optic skull|Crown skull|Pharaoh|Solar skull','#431425'],
 ['Wolves','Storm wolf|Moon howl|Steel wolf|Visor wolf|Spirit wolf','#0c2340'],
 ['Masks','Horn mask|Airlock|Third eye|Pulse mask|Porcelain','#251340']
];
const nightColors=['fff1a8 ff603d bd3574','cafcff 39ddfb 876bff','fff6b8 ffbe39 d95384','fff0b0 40e6da 4486ff','fff5cc ff87ce b16bff','efffff 31dfff 5182ff','fff5ce 74caff 455bc2','d9fbff 87bfff ae63ff','ffe5a7 ff477c ac5cff','fff8fc 69ffe0 6974ed','fff2be ff405e d44aff','bbffff 3ceebb 4988e5','fffaaa b972ff 5577ff','efffff 51eeff e75aff','fff9e6 ff4672 7661ff'];
nightSets.forEach(([label,names,bg],n)=>{
 artLabels[15+n]=names.split('|');souls[15+n]=[label,label,'#fff','#7eeaff','#6778ff',bg,'#060915'];
});
nightColors.forEach((v,j)=>customInk[75+j]=v.split(' ').map(x=>'#'+x));
const wildSlots=[30,31,32,33,34,40,41,42,43,44,55,56,57,58,59];
const relocated={38:32,39:34,47:40,60:57,67:58,90:59};
for(const [dest,src] of Object.entries(relocated)){
 artLabels[Math.floor(dest/5)][dest%5]=artLabels[Math.floor(src/5)][src%5];
 customInk[dest]=customInk[src]||souls[Math.floor(src/5)].slice(2,5);
}
const legends=[
 ['Ember','Fire drake|Tiger roar|Seven tails|Sun crest|Red scarf','#351320'],
 ['Frost','Sky wyvern|Snow pounce|Frost fox|Ice guard|Mist ninja','#0b2941'],
 ['Neon','Jade wyrm|Volt tiger|Dusk fox|Bloom helm|Glitch ninja','#211039']
];
legends.forEach(([label,names,bg],n)=>{
 let i=[6,8,11][n];artLabels[i]=names.split('|');souls[i]=[label,label,'#fff','#7eeaff','#6778ff',bg,'#060915'];
});
const wildColors=['fff8b6 ff792f e63757','fff3cd ff942e e14927','fff2da ff624a b4418c','fff2a1 ff5240 b35076','fff4a8 ff404a 6873b2','e9ffff 44d7ff 696bdf','ffffff 90e8ff 3783ee','eaffff 6fcfff 766aff','fff7bd 52ddec 4761ab','d5ffff 5cf6e1 4376aa','fff8a9 2cffa7 168e99','fffea8 ab66ff 20dcef','fff6cf ff80bd 9763ff','ffebf4 f592cd 9560ed','b9fff6 8a6cff fe53bf'];
wildSlots.forEach((v,j)=>customInk[v]=wildColors[j].split(' ').map(x=>'#'+x));
souls[7][1]='Creatures';souls[9][1]='City life';souls[12][1]='Sound';souls[13][1]='Energy';souls[18][1]='Patterns';
const soulMoves=artLabels.flat();
function livingArt(g,i,m,time,sz,view,background,volume=0){
 const [,,hi,mid,lo,top,bottom]=souls[i],t=time,small=sz<=144,step=small?7:5,H=small?9:7;
 g.save();g.textAlign='center';g.textBaseline='middle';
 if(background){const grad=g.createLinearGradient(0,0,50,400);grad.addColorStop(0,top);grad.addColorStop(1,bottom);g.fillStyle=grad;g.globalAlpha=1;g.fillRect(0,0,400,400)}
 const accent=wildSlots.includes(i*5+m)?.94:i>=15&&i<=17?.94+.088*Math.pow(.5+.5*cos(t*3+i+m),4):1;
 const zoom=accent*({head:1.85,half:1.42,full:1.14,scene:1}[view]||1)*(1+volume*.06);
 g.translate(200,200);g.scale(zoom,zoom);g.translate(-200,-200);
 if(i===1&&m===2){oddArt(g,107,t,small,hi,mid,lo);g.restore();return}
 if(i>=5||[1,2,9,11,19].includes(i*5+m)){oddArt(g,i*5+m,t,small,...(customInk[i*5+m]||[hi,mid,lo]));g.restore();return}
 const put=(x,y,ch,c=hi,size=step*1.65,o=1)=>textAt(g,x,y,ch,c,size,clamp01(o));
 const wave=(x,z=0)=>sin(x*.036-t*1.9+z)*7+sin(x*.077+t*1.3+z)*4;
 const row=(x,y,s,c,sz,a)=>put(x,y,s,c,sz,a);
 const grid=fn=>{for(let y=0;y<405;y+=H)for(let x=0;x<405;x+=step)fn(x,y,hash(x*11+y*89))};
 const ramp='.:+*xo%#@';
 const shade=(x,y,q,r,c)=>{if(q<.045)return;let v=clamp01(q);put(x,y,ramp[Math.floor(v*8)],c||(v>.78?hi:v>.43?mid:lo),step*1.69,.55+.45*v)};
 const stars=(count=75)=>{for(let j=0;j<count;j++)put(hash(j)*400,hash(j+800)*400,j%7?'.':'+',j%3?hi:mid,9+4*hash(j+40),.5+.4*sin(t*2+j))};
 function segment(x,y,X,Y,ch,c,sz=11){let n=Math.ceil(Math.hypot(X-x,Y-y)/step);for(let j=0;j<=n;j++){let v=j/max(n,1);put(mix(x,X,v),mix(y,Y,v),ch,c,sz)}}
 function sea(y0){for(let y=y0;y<410;y+=H)for(let x=0;x<=400;x+=step){let v=sin(.11*x+.19*y-t*2)+cos(.04*x-.08*y+t);if(v>-.5)put(x,y+wave(x,y*.03),'~',v>1.43?hi:v>.4?mid:lo,step*1.75,.4+.4*v/2)}}
 if(i===0){
 if(m===0){
 stars(36);for(let j=0;j<22;j++){let p=(hash(j)+t*.6)%1;put(212+112*p,110+98*p*p-88*p+23*hash(j+5),"o",hi,14,1-p)}
 grid((x,y,r)=>{
 let X=x-202-17*sin(t*.9),Y=y-192+8*sin(t*1.3),angle=Math.atan2(Y,X);
 let outer=Math.hypot(X,Y*1.04),inner=Math.hypot(X-46,Y-17);
 let crest=outer<145+wave(x)*.68&&inner>91+4*sin(5*angle-t)&&!(X>44&&Y> -37);
 let base=282+wave(x,1.8)-108*exp(-(((x-76-11*sin(t))/80)**2));
 if(crest||y>base){let foam=(crest&&outer>129+wave(x)*.65)||(crest&&inner<102)||(y<base+13);
 let v=.38+.2*sin(outer*.21-3*angle+3*t)+.18*r+.12*cos(Y*.19-2*t);
 put(x,y,foam?'#*%+'[Math.floor(r*4)]:v>.6?'~':v>.35?'=':':',foam?'#cdffff':v>.6?mid:v>.36?'#078fc7':'#2454a0',step*1.76,foam?1:.86)}
 });
 for(let n=0;n<65;n++){let p=(hash(n)+t*.51)%1;put(226+144*p+hash(n*7)*22,83+135*p*p-100*p+hash(n+18)*52,n%3?'·':'o',hi,8+hash(n*3)*6,1-p)}
 sea(328);
 }else if(m===1){
 landscape(g,0,t,small,background);
 for(let j=0;j<13;j++){const v=(hash(j)+t*.064)%1;put(v*560-80,105+hash(j+7)*192+12*sin(t+j),j%3?'><(((°>':'>-<>',j%3?hi:'#ffb25d',13+hash(j)*7,.9)}
 }else if(m===2){
 sea(302);let bx=194+28*sin(t*.7),by=210+13*sin(2*t);
 grid((x,y,r)=>{let X=x-bx,Y=y-by;if((X/119)**2+(Y/67)**2<1||X>68&&X<167&&abs(Y+21)<(X-68)*.59)shade(x,y,.44+.29*r+.25*sin(.044*Y),r,Y>30?hi:null)});
 put(bx-74,by-9,'o',bottom,19);row(bx-67,by+20,'\\____/',bottom,16);
 for(let j=0;j<55;j++){let p=(j/55+t*.65)%1;put(bx-18+(j%2?1:-1)*62*p,by-61-310*p+274*p*p,'*',hi,10,1-p)}
 }else if(m===3){stars();let y=249+wave(200);for(let n=0;n<27;n++)put(188+n*2,76+n*.32+6*sin(t*4+n*.18),">","#ffc664",13);sea(y+28);segment(187,79,187,y,'|',hi);grid((x,v,r)=>{if(v>92&&v<y-8&&x<181&&x>181-(v-92)*.66)shade(x,v,.66+r*.33,r,'#ffd991');if(v>114&&v<y-8&&x>194&&x<194+(v-114)*.58)shade(x,v,.6+r*.4,r,hi);if(v>=y&&v<y+32&&abs(x-186)<127-(v-y)*1.5)shade(x,v,.67+r*.3,r,mid)});row(207,87,'|>>>','#ff876d',17)}
 else{for(let j=0;j<730;j++){let r=16+165*hash(j),a=j*PI*.5+t*1.5+r*.055;put(200+r*cos(a),200+.74*r*sin(a),j%4?'~':'o',j%3?mid:hi,11,.5+.49*hash(j+6))}}
 }
 if(i===1){
 for(let j=0;j<96;j++){let p=(hash(j)+t*(.1+.19*hash(j+71)))%1;put(400*hash(j+45)+14*sin(j+t*3),400-420*p,j%5?'.':'+',j%2?mid:hi,11,1-p)}
 if(m===1)for(let j=0;j<65;j++){let q=(hash(j)+t*.57)%1;put(200+(hash(j+80)-.5)*284*q,186-139*sin(q*PI)+q*71,"*",j%2?hi:mid,14,1-q*.65)}
 if(m===0||m===1||m===4){
 grid((x,y,r)=>{let X=x-200,Y=400-y;
 if(m===1&&y>188&&abs(X)<33+(y-188)*.92){shade(x,y,.21+r*.36,r,abs(X+14*sin(.05*y+t))<10?hi:'#9b4347');return}
 if(m===4&&Y<185&&abs(X)<47){shade(x,y,.47+r*.35+.13*cos(X*.05),r,'#ffb582');return}
 let z=m===1?(Y-204)*1.7:m===4?(Y-184)*2.12:Y;
 if(z<0)return;
 let a=(m===0?144:m===1?52:39)*(1-z/401),d=abs(X+(z*.14+3)*sin(z*.022-t*2.35)+8*sin(z*.06-t*5));
 let v=1-d/max(1,a)-z/515+.18*sin(x*.11-z*.028+4*t)+.14*r;
 if(v>.02)shade(x,y,.2+v,r,v>.7?'#fff5b0':v>.45?'#ffbf35':v>.25?'#ff6727':'#e52d60')
 });
 }else if(m===2){grid((x,y,r)=>{let X=abs(x-200),Y=y-193-15*sin(3*t),z=Y+X*(.5+.33*sin(t*4));if(X<177&&z>0&&z<(177-X)*.61+12*sin(X*.29)||X<19&&Y>-31&&Y<90||Y>70&&Y<172&&X<(173-Y)*.43)shade(x,y,.48+r*.25+.25*cos(X*.26-t*4),r)})}
 else for(let j=0;j<5;j++){let p=(t*.43+j*.37)%1;for(let h=0;h<80;h++){let a=h*2.4,r=112*Math.sqrt(p)*(.6+hash(h)*.6);put(75+hash(j)*260+r*cos(a),70+hash(j+17)*197+r*sin(a)+p*p*72,h%2?'*':'+',[hi,mid,lo,'#ff97e0','#64e9ff'][j],12,1-p)}}
 }
 if(i===2){
 stars(85);
 if(m===0||m===2)for(let j=0;j<21;j++)put(35+hash(j+5)*320+14*sin(t+j),270+78*sin(j+t*.75),"+",hi,11+6*sin(j+2*t),.68+.3*cos(j+t*3));
 if(m===4)for(let j=0;j<4;j++)for(let h=0;h<48;h++)put(200+(48+26*j)*cos(h*.131),364+(5+3*j)*sin(h*.131)+3*sin(3*t+j),"~",hi,10,.63);
 
 if(m===0||m===3||m===4){
 if(m===3){
 grid((x,y,r)=>{let d=Math.hypot(x-266,y-91+12*sin(t));if(d<43)put(x,y,d<33?'#':'*','#fff3b3',step*1.65,.98)});
 for(let j=0;j<3;j++)for(let x=0;x<400;x+=step){
 let dx=x-[85,215,320][j],h=[144,86,174][j]+abs(dx)*1.17+6*sin(x*.15+j);
 for(let y=h;y<382&&y<h+149;y+=H){let snow=y<h+27+17*sin(x*.13)+9*cos(x*.21);put(x,y,snow?'#':dx>0?'/':'^',snow?'#d8fff6':dx>0?'#29a3ad':'#398092',step*1.74,snow?.98:.78)}
 }
 for(let j=0;j<3;j++)put(35+(t*26+38*j)%320,77+12*sin(j+t*2),"v",hi,16);sea(329);g.restore();return
 }
 if(m===4){for(let j=0;j<80;j++){let q=(hash(j)+t*.49)%1;put(198+(hash(j+9)-.5)*(100+150*q),351-41*sin(q*PI),'*','#b5ffff',10,1-q)}}
 
 for(let j=0;j<3;j++)for(let x=0;x<404;x+=step){let peak=88+j*73+abs(((x+j*51+10*sin(t*.5+j))%189)-94)*.85;
 for(let y=peak;y<408;y+=H)put(x,y,y-peak<16?'^':j===1?'/':':',y-peak<14?hi:j===2?lo:mid,step*1.6,.24+.17*j)}
 if(m===0)for(let j=0;j<9;j++){let x=15+j*46,n=8+Math.floor(hash(j+32)*21);for(let l=0;l<n;l++)row(x+sin(t+j)*l*.26,387-l*H,'/'+'*'.repeat(Math.floor((n-l)*.55))+'\\',l%3?mid:hi,step*1.5,.9)}
 if(m===4){
 for(let j=0;j<27;j++)for(let h=0;h<30;h++){
 let q=((h*8+t*109+hash(j)*249)%240)/240;
 put(200+(j-13)*(4+3*q*q)+5*sin(j*.46+q*7+t),105+q*238,j%3?'|':':',j%4?'#b8ffff':'#2ecad6',11,.6+.36*sin(q*9+j+t))}
 for(let j=0;j<90;j++){let q=(hash(j)+t*.72)%1;put(200+(hash(j+15)-.5)*(170+q*125),345-36*sin(q*PI)+q*22,'*',hi,12,1-q)}
 }
 }else if(m===1){grid((x,y,r)=>{let X=x-200+(y-200)*.44,Y=y-200;if(abs(Y)<141&&abs(X)<94*(1-(Y/141)**2)){let vein=abs(X)<6||abs((Y+.5*abs(X))%35)<5;shade(x,y,.49+.35*r+.12*sin(t*2+X*.05),r,vein?hi:null)}});segment(142,327,117,371,'/',mid)}
 else for(let j=0;j<3;j++){let x=[90,223,300][j],y=[243,139,287][j]+6*sin(t+j),r=[65,101,49][j];for(let a=-r;a<=r;a+=step)for(let d=-r;d<r*1.4;d+=H){if(d<=0&&a*a+d*d<r*r||d>0&&abs(a)<r*.25)put(x+a,y+d,d>0?'|':hash(a+d)>.8?'o':'#',d>0?hi:j===1?'#ff977a':mid,step*1.6)}}
 }
 if(i===3){stars(135);
 if(m===0||m===2){
 let R=99+4*sin(t*1.8);if(m===2){for(let j=0;j<68;j++){let a=t*.73+j*.008;put(200+R*cos(a),197+R*sin(a),j%3?"*":"+",hi,11+14*j/68,.3+.7*j/68)}}
 if(m===0)for(let j=0;j<520;j++){let a=j*2.4+t*.2,r=128+hash(j)*47;if(sin(a)<0)put(200+r*cos(a),201+r*(sin(a)*.26-cos(a)*.28),'=',mid,10,.64)}
 grid((x,y,r)=>{let X=x-200,Y=y-197,d=Math.hypot(X,Y);
 if(m===2){if(abs(d-R)<23)shade(x,y,1-abs(d-R)/23,r);if(d<R-4)put(x,y,'#',bottom,step*1.8);return}
 if(d<R){let v=.45+.21*cos(Y*.23+X*.044+t)+.22*r-.23*X/R;shade(x,y,v,r)}});
 if(m===0)for(let j=0;j<520;j++){let a=j*2.4+t*.2,r=128+hash(j)*47;if(sin(a)>=0)put(200+r*cos(a),201+r*(sin(a)*.26-cos(a)*.28),j%4?'=':'+',j%3?hi:mid,10,.86)}
 }else if(m===1){for(let j=0;j<1480;j++){let r=182*hash(j),a=.028*r+j%3*2.094+t*.45+hash(j+8)*.49;put(200+r*cos(a),200+.65*r*sin(a),j%4?'.':'*',j%3?hi:mid,12,.87)}}
 else if(m===3){for(let j=0;j<550;j++){let p=hash(j),x=135+78*cos(t*.8)+175*p,y=233-63*cos(t*.8)-130*p+(hash(j+10)-.5)*(p*62+31);put(x,y,j%3?'*':'+',p<.24?hi:mid,11,1-p)}}
 else for(let j=0;j<9;j++){let pt=n=>[47+n*38,200+84*sin(n*1.32+t*.6)];if(j<8)segment(...pt(j),...pt(j+1),'.',mid);put(...pt(j),'*',hi,27)}
 }
 if(i===4){
 if(m===3){for(let j=0;j<45;j++){let a=j*.14+t*2;put(200+38*cos(a),200+38*sin(a),"*",hi,11)}}
 if(m===4)for(let j=0;j<4;j++){let a=t+j*PI/2;put(200+73*cos(a),200+73*sin(a),"+",hi,19)}
 if(m===0){for(let j=0;j<36;j++){let y=(hash(j)*630+t*(31+hash(j+72)*85))%630-20;for(let h=0;h<23;h++)put(5+j*11,y-14*h,(h+j+Math.floor(t*2))%2,h<2?hi:mid,h===0?19:14,1-h/23)}}
 else if(m===1){for(let y=10;y<400;y+=7){let x=110*sin(y*.039+t*2);if(y%5===0)segment(200-x,y,200+x,y,'-',sin(t*3+y*.03)>.48?hi:lo);put(200+x,y,'01',hi,15);put(200-x,y,'10',mid,15)}}
 else if(m===2){for(let x=7;x<400;x+=9){let h=12+137*abs(sin(x*.041+t*3)*cos(x*.13-t))*(1+volume);for(let y=-h;y<h;y+=10)put(x,200+y,'=',abs(y)>h*.76?hi:abs(x-200-144*sin(t*2))<24?lo:mid,13)}}
 else if(m===3){const pts=Array.from({length:8},(_,j)=>{let x=j&1?85:-85,y=j&2?85:-85,z=j&4?85:-85;return [200+x*cos(t)+z*sin(t),200+.9*y+.38*(z*cos(t)-x*sin(t))]});for(let j=0;j<8;j++)for(let bit of [1,2,4])if(!(j&bit))segment(...pts[j],...pts[j|bit],bit===1?'0':'1',bit===2?hi:mid,14)}
 else for(let j=0;j<15;j++){let r=(j*15+t*24)%221;for(let h=0;h<4;h++){let xy=n=>[200+r*cos(n*PI/2+t*.5+r*.004),200+r*sin(n*PI/2+t*.5+r*.004)];segment(...xy(h),...xy(h+1),j%2?'1':'0',j%2?mid:lo,10)}}
 }
 g.restore()
}

let ascii=false,framing='scene',previewSize=320,screenSize=320;
const worldCanvas=$('#world'),paint=worldCanvas.getContext('2d');
const typeface=' "SFMono-Regular",Menlo,Consolas,monospace';
function hash(n){let a=sin(n*127.1+311.7)*43758.5453;return a-Math.floor(a)}
function textAt(g,x,y,ch,c,size,alpha=1,weight=700){
 g.globalAlpha=alpha;g.fillStyle=c;g.font=weight+' '+size+'px'+typeface;g.fillText(ch,x,y)
}
function landscape(g,i,time,small,background=true){
 const [,,light,mid,deep,top,bottom]=souls[i],grad=g.createLinearGradient(0,0,0,400);
 grad.addColorStop(0,top);grad.addColorStop(1,bottom);g.fillStyle=grad;g.globalAlpha=1;if(background)g.fillRect(0,0,400,400);
 const glyph=(x,y,ch,c,s=10,a=.6)=>textAt(g,x,y,ch,c,s,a);
 const n=small?45:114;
 for(let j=0;j<n;j++){
  const r=hash(j),v=hash(j+130),x=r*400,y=(480+410*v-time*(5+r*9))%410;
  if(i===4){
   let y0=(v*480+time*(13+r*33))%480-50;
   for(let h=0;h<5;h++)glyph(x,y0-h*12,(j+h+Math.floor(time*2))%2,mid,11,.3-.055*h);
  }else if(i===0)glyph(x+5*sin(time+j),((y%410)+410)%410,j%5?'·':'o',j%3?mid:light,6+8*r,.17+.36*v);
  else if(i===1)glyph(x+14*sin(time+j),400-((v*420+time*(18+43*r))%415),'.:+*x'[j%5],j%3?mid:light,7+r*8,.26+.36*r);
  else glyph(x,400*v,j%8?'.':'+',j%3?light:mid,7+r*8,.38+.32*sin(2*time+j));
 }
 if(i===0){
  for(let j=0;j<4;j++)for(let x=0;x<410;x+=9)glyph(x,14+j*8+5*sin(x*.047+time+j*.7),'~',j%2?light:mid,16,.47-j*.085);
  for(let j=0;j<6;j++){
   let x=((hash(j+3)*500+time*(11+3*j))%500)-50;
   glyph(j%2?400-x:x,63+j*48+6*sin(time+j),j%2?'<°)))><':'><(((°>',j%3?mid:'#ffbc66',j%2?10:12,.62)
  }
  for(let j=0;j<19;j++){let x=j*23,h=3+Math.floor(hash(j)*8);for(let l=0;l<h;l++)glyph(x+l*1.1*sin(time+j+l*.3),393-8*l,l===h-1?'Y':l%2?')':'(',j%4?mid:'#fe86ad',13,.58)}
 }
 if(i===1||i===0)for(let y=0;y<8;y++)for(let x=0;x<410;x+=8){
  let h=3+2*sin(x*.06+time)+2*hash(x)+sin(4*time+x);
  if(y<h)glyph(x,400-y*8,'#%xo*+:. '[y],i?y<3?deep:mid:deep,12,.54-y*.042)
 }
 if(i===2){
  for(let j=0;j<12;j++){let x=hash(80+j)*400,h=5+Math.floor(hash(j)*10);for(let l=0;l<h;l++)glyph(x,391-l*9,'/'.concat('*'.repeat(h-l),'\\'),j%2?deep:mid,10,.21+j%3*.07)}
  for(let j=0;j<22;j++)glyph(200+182*sin(j*91+time*.12),206+162*cos(j*61+time*.2),'*',light,12,.56+.42*sin(time*2+j))
 }
 if(i===3){for(let j=0;j<4;j++){let x=50+j*102,r=j%2?13:24,y=j%2?335:65;for(let h=-r;h<=r;h+=6){let len=Math.floor(Math.sqrt(r*r-h*h)/3);glyph(x,y+h,'*o+#'[j].repeat(len),j%2?mid:deep,9,.7)}glyph(x,y,'--====--',light,11,.62)}}
 g.globalAlpha=1
}
const camera=$('#viewport'),scene=$('#scene'),worldNames=souls.map(s=>s[1]);
let anime=false;
const crew=(()=>{
const surface=document.createElement('canvas');surface.id='crewRig';camera.append(surface);
const ctx=surface.getContext('2d'),names=['Rin','Maple'],assets={};
let cow=false,ready=false;
let loading=Promise.resolve(),rigFailed=false;
function loadRig(urls){
 ready=false;
 loading=Promise.all(Object.entries(urls).map(async([n,src])=>{let img=new Image();img.decoding='async';img.src=src;await img.decode();assets[n]=img})).then(()=>{build();ready=true}).catch(()=>{rigFailed=true});
 return loading
}
const buffer=(w,h)=>{let canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas};
const isolate=(src,x,y,w,h,outline)=>{
 const a=buffer(w,h),c=a.getContext('2d');c.save();c.translate(-x,-y);
 if(outline)c.clip(new Path2D(outline));c.drawImage(src,0,0);c.restore();return a
};
const parts=[];
// Where each rig picture sits on the face (Rin, Maple), as the painted sheets were cut.
const RIG_AT=[{eyes:[[181,322,174,136],[389,317,161,136]],laugh:[308,451,132,100],speak:[936,451,132,100]},{eyes:[[208,255,158,168],[425,255,151,168]],laugh:[212,973,288,190],speak:[839,973,288,190]}];
function build(){
 const k=+cow,g=n=>assets[n],at=RIG_AT[k],patch=(im,[x,y,w,h])=>({a:im,x,y,w,h});
 const arms=[g('arm_left'),g('arm_right')],face=g('face');
 parts[k]={mouths:[1,2,3,4,5,6,7,8].map(i=>g('mouth_'+i)),lids:[1,2,3,4].map(i=>g('lid_'+i)),short:arms.map(im=>isolate(im,0,0,im.width,480)),face,
  eyes:[patch(g('eye_left'),at.eyes[0]),patch(g('eye_right'),at.eyes[1])],coat:g('coat'),arms,legs:[g('leg_left'),g('leg_right')],hands:[g('hand_peace'),g('hand_open')],
  laughing:patch(g('laugh'),at.laugh),speaking:patch(g('speak'),at.speak),composite:buffer(face.width,face.height)}
}
// Two-bone skinning. Vertices near a joint share the rotations of both bones.
function mesh(c,img,nx,ny,move){
 const w=img.width,h=img.height,dx=w/nx,dy=h/ny;
 let last=[];
 function tri(a,b,d){
  const [x,y,X,Y]=a,du=b[0]-x,dv=b[1]-y,eu=d[0]-x,ev=d[1]-y,det=du*ev-dv*eu;
  const A=((b[2]-X)*ev-(d[2]-X)*dv)/det,B=((b[3]-Y)*ev-(d[3]-Y)*dv)/det;
  const C=((d[2]-X)*du-(b[2]-X)*eu)/det,D=((d[3]-Y)*du-(b[3]-Y)*eu)/det;
  const cx=(X+b[2]+d[2])/3,cy=(Y+b[3]+d[3])/3;
  c.save();c.beginPath();
  for(let pt of [a,b,d]){let xx=pt[2]-cx,yy=pt[3]-cy,f=1+.8/Math.max(1,Math.hypot(xx,yy));c.lineTo(cx+xx*f,cy+yy*f)}
  c.closePath();c.clip();c.transform(A,B,C,D,X-A*x-C*y,Y-B*x-D*y);
  let sx=Math.max(0,Math.min(x,b[0],d[0])-5),sy=Math.max(0,Math.min(y,b[1],d[1])-5);
  c.drawImage(img,sx,sy,dx+10,dy+10,sx,sy,dx+10,dy+10);c.restore();
 }
 for(let j=0;j<=ny;j++){const row=[];for(let i=0;i<=nx;i++){
  const x=dx*i,y=dy*j;row.push([x,y,...move(x,y)]);
  if(i&&j){tri(last[i-1],last[i],row[i]);tri(last[i-1],row[i],row[i-1])}
 }last=row}
}
const rad=Math.PI/180,unit=x=>Math.min(1,Math.max(0,x)),ease=x=>x*x*(3-2*x);
function joint(c,img,origin,knee,scale,rot,bend,cutHeight=img.height){
 const [ox,oy]=origin,[kx,ky]=knee,angle=rad*bend,s=Math.sin(angle),co=Math.cos(angle);
 const map=(x,y)=>{const blend=ease(unit(.5+(y-ky)/160));
 return [(x-ox+blend*((co-1)*(x-kx)-s*(y-ky)))*scale,(y-oy+blend*(s*(x-kx)+(co-1)*(y-ky)))*scale]};
 c.save();c.rotate(rot*rad);
 if(Math.abs(bend)<2)c.drawImage(img,0,0,img.width,cutHeight,-ox*scale,-oy*scale,img.width*scale,cutHeight*scale);
 else mesh(c,img,2,10,map);
 c.restore();return map
}
function facialFrames(k){
 const sheet=assets[k?'maple-frames':'rin-frames'];
 function frame(x,y,w,h,soft){
  const a=isolate(sheet,x,y,w,h),c=a.getContext('2d');
  c.globalCompositeOperation='destination-in';c.translate(w/2,h/2);c.scale(w/2,h/2);
  let fade=c.createRadialGradient(0,0,soft,0,0,1);fade.addColorStop(0,'black');fade.addColorStop(1,'transparent');c.fillStyle=fade;c.fillRect(-1,-1,2,2);return a
 }
 const mouths=Array.from({length:8},(_,i)=>k?frame(362*(i%4),362*(i>>2)+36,362,297,.72):frame(362*(i%4)+22,(i<4?18:285),320,240,.79));
 const lids=Array.from({length:4},(_,i)=>k?frame(i*362,738,362,332,.8):frame(i*362+10,538,350,253,.8));
 return {mouths,lids}
}
let mouthPhase=0,rounded=0;
function faceArt(a,q,blink,dt,tm){
 let h=a.composite,c=h.getContext('2d'),k=cow;
 c.clearRect(0,0,h.width,h.height);c.drawImage(a.face,0,0);
 const layer=(img,x,y,w,h,weight=1,flip=false,angle=0)=>{
  if(weight<.003)return;c.save();c.globalAlpha=unit(weight);c.translate(x,y);c.rotate(angle);if(flip)c.scale(-1,1);c.drawImage(img,-w/2,-h/2,w,h);c.restore()
 };
 for(let i=0;i<2;i++){
  const amt=unit(Math.max(blink,q.close,i?q.wink:0)),x=k?(i?486:288):(i?466:269),y=k?350:(i?388:392);
  const st=Math.round(amt*3);
  if(st>0){
   const f=a.eyes[i];
   if(!k)layer(f.a,f.x+f.w/2,f.y+f.h/2,f.w,f.h);
   if(k||st!==3)layer(a.lids[st],x,y,k?144:157,k?125:115,1,k?i===1:i===0,k?0:(i?-.095:.095));
  }
 }
 const target=unit((q.mouth-1)/16)*4,step=Math.min(.92,dt*(target>mouthPhase?23:26));
 mouthPhase+=Math.sign(target-mouthPhase)*Math.min(Math.abs(target-mouthPhase),step);
 rounded+=(unit((q.round-.23)*2)-rounded)*(1-Math.exp(-dt*22));
 const X=k?402:375,Y=k?480:499,w=k?254:137,hh=k?207:102;
 let st=Math.round(mouthPhase);
 if(st>0){
  let round=rounded>.63&&mouthPhase>.78;
  if(mode===2&&mouthPhase>2.65&&!k)layer(a.laughing.a,374,501,132,100);
  else{
   let idx=round?(mouthPhase>2.2?7:6):st;
   if(mode===19&&st===1)idx=5;
   let factor=round?.8+.12*mouthPhase:1+(mouthPhase-st)*.18;
   // Anchor to the upper lip so the opening follows the jaw.
   const lip=k?Y-22:Y-7;
   if(k){
    let frame=a.mouths[idx],offset=idx===7?8:idx===6?7:0;
    c.save();c.beginPath();c.rect(X-w/2,Y-hh/2,w,hh+16);c.clip();
    const cut=130;
    c.drawImage(frame,0,0,362,cut,X-w/2,Y-hh/2,w,cut*hh/297);
    c.drawImage(frame,0,cut,362,297-cut,X-w/2,Y-hh/2+cut*hh/297-.3,w,(297-cut)*hh/297*factor+.3);c.restore();
   }else layer(a.mouths[idx],X,lip+(Y-lip)*factor,w,hh*factor);
  }
 }
 return h
}
const actions=['Breathe','Wave','Peace','Talk','Think','Type','Cheer','Oops','Sleep','Look','Walk','Run','Dance','Jump','Wind','Rain','Heat','Laugh','Shy','Nod','Face test'];
const glyphs=['✧','☼','V','◖','?','⌨','★','!','☾','◎','↗','»','♫','↑','≋','☂','☀','⌣','♡','✓','◉'];
const ux=actions.map((name,i)=>{const a=document.createElement('button');a.className='state';a.innerHTML='<span aria-hidden="true">'+glyphs[i]+'</span>'+name;a.onclick=()=>{tour=false;paused=false;state(i)};return a});
let tx=0,ty=0,lookX=0,lookY=0,lastT=-1,phase=0,prev={},current={},since=0,level=0,oldCrop='scene',oldSz=320,returnMode=0;
camera.addEventListener('pointermove',ev=>{if(!anime)return;let r=camera.getBoundingClientRect();tx=(ev.clientX-r.left)/r.width*2-1;ty=(ev.clientY-r.top)/r.height*2-1});
camera.addEventListener('pointerleave',()=>tx=ty=0);
function pose(i,time,dt,amp){
const S=Math.sin,C=Math.cos,u=time-since,breath=S(time*2.85),nod=S(time*4.7),gaze=S(time*1.6),joy=.5-.5*C(u*4.3);
const jump=Math.max(0,S(u*3.4)),happy=jump*jump,flap=S(time*9),targets={x:0,y:0,a:0,tilt:1.9*S(time*1.8),chin:-1.6*breath,ax:0,ay:0,L:13+2*breath,R:13-2*breath,l:-6,r:-6,wl:0,wr:0,ml:0,mr:0,legL:4,legR:4,kL:0,kR:0,footL:0,footR:0,close:0,wink:0,brow:0,mouth:1,round:0,smile:1,blush:0,wind:0,hop:0,lean:0};
const q=targets;
switch(i){
 case 1:Object.assign(q,{R:74+5*nod,r:83+16*flap,wr:17*flap,mr:1,tilt:-6+2*nod,x:-4,mouth:7+3*breath});break;
 case 2:Object.assign(q,{L:77,r:-6,wl:3+5*nod,ml:2,wink:1,tilt:-8+3*breath,R:14,l:94,mouth:16});break;
 case 3:Object.assign(q,{R:39+10*nod,r:74+10*breath,wr:-26,mr:1,L:19+6*breath,l:17+5*nod,tilt:4*breath,chin:amp*6-1,mouth:1+18*amp,round:amp*(.5+.5*nod),brow:-3*amp});break;
 case 4:Object.assign(q,{R:63,r:145,wr:16,tilt:9+2*breath,ax:-.74,ay:-.55,brow:3,mouth:2,round:.76,smile:0,L:21,l:-53});break;
 case 5:Object.assign(q,{L:5,R:5,l:-51+flap*7,r:-51-flap*7,wl:14,wr:14,ml:1,mr:1,chin:8,tilt:1.6*flap,ay:.85,mouth:0});break;
 case 6:Object.assign(q,{L:136+10*nod,R:136+10*nod,l:14,r:14,hop:32*happy,close:1,mouth:17,legL:10+15*happy,legR:10+15*happy,tilt:6*nod});break;
 case 7:Object.assign(q,{L:57,R:57,l:93,r:93,ml:1,mr:1,brow:-10,round:1,mouth:14+3*breath,chin:-5,tilt:4*flap,lean:-3});break;
 case 8:Object.assign(q,{close:1,tilt:15+3*breath,chin:11+4*breath,y:6,mouth:3+2*breath,round:.88,L:9,R:9});break;
 case 9:Object.assign(q,{ax:.9*gaze,ay:.6*C(time*2.2),tilt:7*gaze,brow:-3});break;
 case 10:case 11:{
 let running=i===11,theta=time*(running?10:5.4),stride=S(theta),push=C(theta),swing=running?39:23;
 Object.assign(q,{x:8*stride,hop:(running?17:8)*push*push,tilt:stride*4,lean:running?7:2,L:18+swing*stride,R:18+swing*stride,l:running?32:4,r:running?-43:-5,wind:running?11:4,mouth:running?6:1,legR:6-stride*swing,legL:6-stride*swing,kR:Math.max(0,push)*(running?72:31),kL:Math.min(0,push)*(running?72:31),footR:-15*stride,footL:-15*stride});break}
 case 12:Object.assign(q,{x:18*nod,tilt:12*nod,lean:-8*nod,L:78+49*nod,R:78-49*nod,l:33+15*breath,r:33-15*breath,ml:1,mr:1,hop:9*flap*flap,mouth:11,legL:15,legR:15});break;
 case 13:Object.assign(q,{hop:63*happy,R:34+102*happy,L:34+102*happy,ml:1,mr:1,mouth:12*happy,kL:42*happy,kR:42*happy,legL:13,legR:13,tilt:6*jump});break;
 case 14:Object.assign(q,{wind:21+7*nod,lean:8,tilt:-8,ax:.75,L:35,l:94,R:28,r:4,wink:.9,mouth:4});break;
 case 15:Object.assign(q,{wind:4,tilt:-6,R:26,r:28,wr:-5,L:13,ax:.4,ay:-.4,mouth:3,round:.6});break;
 case 16:Object.assign(q,{L:57,l:105+15*flap,ml:1,wl:18*flap,brow:5,chin:5,mouth:9,round:.6,tilt:5});break;
 case 17:Object.assign(q,{mouth:12+7*flap,close:1,tilt:7*breath,chin:5*flap,hop:5+4*flap,L:22,R:22,l:-45,r:-45});break;
 case 18:Object.assign(q,{L:18,R:18,l:-58,r:-58,ax:-.7,ay:.6,tilt:10,chin:5,mouth:1,brow:4,blush:1});break;
 case 20:{const r=(u%8);Object.assign(q,{tilt:0,chin:0,mouth:1+4*Math.max(0,4-Math.abs(r-2)*2),close:Math.max(0,1-Math.abs(r-5.3)/1.15),wink:Math.max(0,1-Math.abs(r-7.15)/.72)});break}
 case 19:Object.assign(q,{chin:8*nod,tilt:2*breath,ay:.3*nod,mouth:4});break;
}
let blend= Math.min(1,Math.max(0,u/.32));blend=blend*blend*(3-2*blend);
for(const key in targets)current[key]=(prev[key]??targets[key])*(1-blend)+blend*targets[key];
return current
}
function render(time,override){
 if(!ready)return;
 const dt=lastT<0?1/60:Math.max(0,Math.min(.07,time-lastT));lastT=time;
 const S=Math.sin,C=Math.cos,u=time-since,k=+cow,a=parts[k],c=ctx;
 let v=.08+.82*Math.abs(S(time*11.4)*C(time*5.7));
 if(playing){v=voiceLevel()}
 level+=((override??v)-level)*(1-Math.exp(-dt*35));
 let q=pose(mode,time,dt,level);
 let blink=0;if(mode!==20)for(let pt of [1.73,4.52,4.88,8.48]){
  let v=(time%10.1)-pt;blink=Math.max(blink,unit(v<0?1+v/.108:1-v/.158))
 }
 lookX+=(tx-lookX)*(1-Math.exp(-dt*8));lookY+=(ty-lookY)*(1-Math.exp(-dt*8));
 let breath=S(time*(cow?2.45:2.86)),bob=breath*2.6,hip=222,headX=5*(lookX+q.ax),headY=q.chin+lookY*4+bob,sw=Math.round(screenSize*PIXELS);
 if(surface.width!==sw)surface.width=surface.height=sw;
 c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,sw,sw);
 let size=({head:cow?369:338,half:454,full:586,scene:700})[framing],center=({head:-34+headY-q.hop,half:46-q.hop,full:92,scene:93})[framing];
 c.setTransform(sw/size,0,0,sw/size,sw/2,sw/2-center*sw/size);
 function at(x,y,r,fn,sx=1,sy=sx){c.save();c.translate(x,y);c.rotate(r*rad);c.scale(sx,sy);fn();c.restore()}
 function oval(x,y,rx,ry,col){c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=col;c.fill()}
 function stroke(x,y,X,Y,col,w=2){c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.lineWidth=w;c.strokeStyle=col;c.lineCap='round';c.stroke()}
 const text=(s,x,y,sz,col)=>{c.font='900 '+sz+'px Arial';c.textAlign='center';c.fillStyle=col;c.fillText(s,x,y)};
 let walk=mode===10||mode===11,run=mode===11,theta=time*(run?10:5.4);
 const arm=(i)=>{
  let d=i?1:-1,id=i?'R':'L',hand=q[i?'mr':'ml'],angle=q[id],elbow=q[i?'r':'l'],wrist=q[i?'wr':'wl'],swing=walk?S(theta)*d:0;
  let raised=(i===1&&[1,2,4,7,15].includes(mode))||(!i&&[7,14,16].includes(mode));
  if(walk){angle=11+6*swing;elbow=-(run?49:18)*(.6+.4*swing)}
  let img=a.arms[i],scale=k?.297:.277,ox=k?(i?108:168):(i?88:157),oy=k?93:84,kx=k?(i?140:130):(i?134:102),ky=k?274:260;
  let active=!k&&hand>.48,fore=active?a.short[i]:img;
  let rot=-d*(angle-9),bend=-d*Math.max(-82,Math.min(98,elbow+9));
  if(raised&&elbow>92)rot-=d*(elbow-92);
  at(d*(k?74:58),117+bob,rot,()=>{
   let map=joint(c,fore,[ox,oy],[kx,ky],scale,0,bend);
   if(active){
    let [wx,wy]=map(i?155:115,465),peace=hand>1.5;
    let h=a.hands[peace?0:1],w=peace?55:63,len=peace?88:76;
    at(wx,wy,180+bend-d*wrist,()=>c.drawImage(h,-w*(peace?.56:.45),-len+5,w,len),i?-1:1,1)
   }
  },1,walk?1+.13*swing:1);
 };
 const leg=i=>{
  const d=i?1:-1,s=i?'R':'L',img=a.legs[i],stride=walk?d*S(theta):0,lift=Math.max(0,stride);
  let hipTurn=walk?d*(3+lift*6):-d*q['leg'+s],knee=walk?d*lift*(run?21:10):-d*q['k'+s];
  let ox=k?(i?130:219):(i?93:179),oy=56;
  at(d*(k?38:29),216,0,()=>{
   joint(c,img,[ox,oy],[k?(i?145:199):(i?98:174),k?273:244],k?.278:.255,hipTurn,knee)
  },1+lift*.08,walk?1-lift*(run?.32:.17)+q.hop/183:1)
 };
 const behind=()=>{
  if(mode===15){for(let j=0;j<52;j++){let x=hash(j)*580-290,y=(time*378+hash(j+55)*590)%590-190;stroke(x,y,x-5,y+18,'#518dda',3)}
  }
 };
 behind();
 at(q.x,q.y-q.hop,0,()=>{
   leg(0);leg(1);
   at(0,hip,q.lean,()=>{
    c.translate(0,-hip);
    const forward=i=>Math.abs(q[i?'r':'l'])>23||q[i?'R':'L']>48||walk;
    for(let i=0;i<2;i++)if(!forward(i))arm(i);
    c.drawImage(a.coat,k?-90:-82,52+bob,k?180:164,188-bob);
    at(headX,headY,q.tilt+lookX*4,()=>{
     let face=faceArt(a,q,blink,dt,time),w=k?312:292,h=k?263:245;
     c.translate(k?-157:-152,k?-171:-163);
     mesh(c,face,10,9,(x,y)=>{
      let xx=x/face.width,yy=y/face.height,fringe=unit((.48-yy)*2.8),side=unit((Math.abs(xx-.5)-.27)*6);
      let wind=(q.wind*.45+2.6*S(time*3.1+xx*3))*(k?.54:1);
      return [xx*w+wind*(fringe+side*.6)+lookX*2*(1-side),yy*h+1.6*fringe*S(time*3.2+xx*7)+side*2.6*C(time*2.5+yy*6)]
     })
    });
    for(let i=0;i<2;i++)if(forward(i))arm(i)
   })
 });
 c.save();c.globalAlpha=unit(u*5);
 if(mode===4||mode===7)text(mode===4?'?':'!',167,-67+7*breath,54,mode===4?'#7256ed':'#eb4767');
 if(mode===5){c.fillStyle='#564e8b';c.beginPath();c.roundRect(-91,193,182,89,9);c.fill();stroke(-98,281,98,281,'#a69bde',8);text('✦',0,251,33,'#77fce9')}
 if(mode===6||mode===13||mode===2)for(let i=0;i<8;i++){let z=i*2.4,r=176+18*S(i+time*4);text('✦',r*C(z),r*S(z)+14,16+13*Math.abs(S(i+time*3)),['#19baae','#fe6082','#ffbc0a'][i%3])}
 if(mode===8)for(let i=0;i<3;i++){let r=(time*.46+i/3)%1;text('z',134+57*r,-15-127*r,16+r*26,'#7351bc')}
 if(mode===12)for(let i=0;i<4;i++)text(i%2?'♪':'♫',(i%2?1:-1)*(176+20*S(time*3+i)),105-((time*76+i*69)%237),36,i%2?'#fe527d':'#7965c2');
 if(mode===14)for(let i=0;i<8;i++){let x=235-(time*268+i*92)%560;stroke(x,-91+i*56,x-72,-80+i*56,'#70aeda',3)}
 if(mode===16){text('☀',167,-101,54,'#ffb515');text('💧',-104,24,24,'#45bdea')}
 if(mode===18)for(let d of [-1,1])for(let i=0;i<3;i++)stroke(d*(60+6*i),36,d*(64+i*6),29,'#ea8175',2);
 c.restore()
}
let cropBeforeTest='half';function change(i){i=(i+actions.length)%actions.length;if(playing&&i!==3)stopVoice();if(anime&&mode===20&&i!==20){framing=cropBeforeTest;updateCamera()}if(i===20&&mode!==20){cropBeforeTest=framing;framing='head';updateCamera()}prev={...current};mode=(i+actions.length)%actions.length;since=start=t;refresh()}
function enter(which=0){cow=which===1;mouthPhase=3.8;rounded=0;index=+cow;ux[2].lastChild.textContent=cow?"Wink":"Peace";if(playing)stopVoice();if(!anime){oldCrop=framing;oldSz=previewSize}ascii=stick=tour=paused=nightOnly=false;anime=true;index=+cow;framing='half';previewSize=320;
 document.body.classList.remove('people','souls');document.body.classList.add('anime');document.body.classList.toggle('maple',cow);
 for(let id of ['souls','people','geometry','anime'])$('#'+id).setAttribute('aria-pressed',id==='anime');
 $('#filters').replaceChildren();$('.states').replaceChildren(...ux);$('aside h2').textContent='Expressions & moves';$('.states').scrollTop=0;mode=0;$('#gallery').insertBefore($('#crewGrid'),$('.library').nextElementSibling);
 resizeView();updateCamera();catalogue();prev={};current={};change(2);render(t)
}
function leave(){if(!anime)return;anime=false;$('#maple').setAttribute('aria-pressed',false);$('#cowCard').setAttribute('aria-pressed',false);document.body.classList.remove('anime');$('#anime').setAttribute('aria-pressed',false);$('#crewCard').setAttribute('aria-pressed',false);if(playing)stopVoice();framing=oldCrop;previewSize=oldSz;resizeView()}
function show(){ $('#tag').innerHTML=names[+cow]+' <span> / '+(cow&&mode===2?'Wink':actions[mode])+'</span>';$('#hint').textContent=mode===20?'Slow motion · mouth, blink, wink':'Tap for the next move';$('#count').textContent=mode===20?'Slow motion':(mode+1)+' / 20';
 $('#tour').innerHTML=icon(tour?'stop':'play')+(tour?'Stop preview':'Play all');$('#voice').innerHTML=icon(playing?'stop':'audio')+(playing?'Stop voice':'Play voice sample');$('#pause').innerHTML=icon(paused?'play':'pause');$('#pause').setAttribute('aria-label',paused?'Resume motion':'Pause motion');
 ux.forEach((b,j)=>b.setAttribute('aria-pressed',mode===j));const box=$('.states'),rect=ux[mode].getBoundingClientRect(),r=box.getBoundingClientRect();if(rect.bottom>r.bottom||rect.top<r.top)box.scrollTop+=rect.top-r.top-48;camera.setAttribute('aria-label',names[+cow]+' · '+actions[mode]);$('#crewCard').setAttribute('aria-pressed',!cow);$('#cowCard').setAttribute('aria-pressed',cow);$('#anime').setAttribute('aria-pressed',!cow);$('#maple').setAttribute('aria-pressed',cow)
}
return {enter,leave,change,show,render,loadRig,get ready(){return ready},get failed(){return rigFailed},length:actions.length}
})();

let lastPaint=-1,headTarget=[0,-52];
function resizeView(){
 screenSize=previewSize;
 camera.style.width=camera.style.height=screenSize+'px';
 worldCanvas.width=worldCanvas.height=Math.round(screenSize*PIXELS);lastPaint=-1;
}
function updateCamera(){
 document.querySelectorAll('#views button').forEach((b,j)=>b.textContent=(ascii?['Detail','Closer','Full','Scene']:['Head','Half','Full','Scene'])[j]);
 
 scene.style.visibility=ascii?'hidden':'visible';
 for(let b of document.querySelectorAll('#views button'))b.setAttribute('aria-pressed',b.dataset.view===framing);
 $('#szRange').value=previewSize;lastPaint=-1;
}
function drawPreview(force=false){
 if(!force&&t===lastPaint)return;
 if(!force&&lastPaint>=0&&t-lastPaint<.031)return;
 lastPaint=t;
 let w=worldCanvas.width;paint.setTransform(w/400,0,0,w/400,0,0);
 paint.globalAlpha=1;paint.clearRect(0,0,400,400);paint.textAlign='center';paint.textBaseline='middle';
 if(ascii){
 let voice=0;
 if(playing){voice=voiceLevel()}
 livingArt(paint,index,mode%5,mode===98?t-start+.28:t,screenSize,framing,false,voice);
 }
 if(!ascii){
 let cx=0,cy=0,span=framing==='scene'?530:framing==='full'?400:framing==='half'?270:175;
 if(framing==='head'||framing==='half'){
 if(stick){cx=headTarget[0];cy=headTarget[1]+(framing==='half'?49:0)}
 else{let [, , ,x,y,s]=shapes[index],a=z.a*PI/180;cx=z.x+x*z.sx*cos(a)-y*z.sy*sin(a);cy=z.y+y*z.sy*cos(a)+x*z.sx*sin(a);span=(framing==='half'?212:133)*s;cy+=framing==='half'?12:0}
 }else if(framing==='full'){cx=stick?(previousPose?.x||0):z.x}
 scene.setAttribute('viewBox',[cx-span/2,cy-span/2,span,span].join(' '));
 }
}
$('#views').onclick=e=>{if(!e.target.dataset.view)return;framing=e.target.dataset.view;updateCamera()};
$('#szRange').oninput=e=>{previewSize=+e.target.value;resizeView()};

$('#chapter').add(new Option('▶  Skulls · Wolves · Masks','night'));
worldNames.forEach((v,i)=>$('#chapter').add(new Option((i*5+1)+'–'+(i*5+5)+'   '+v,i)));
$('#chapter').onchange=e=>{if(e.target.value==='night'){activeSeries=nightSlots;nightOnly=true;tour=true;paused=false;state(75);return}tour=false;state(+e.target.value*5)};
function pickSoul(n){
 index=(n+souls.length)%souls.length;
 mode=index*5;start=t;
 camera.setAttribute('aria-label',soulMoves[mode]);catalogue();updateCamera();refresh();
}
function selectSouls(n=0){crew.leave();
 if(playing)stopVoice();ascii=true;stick=false;tour=false;depth=mergeFrom=0;layoutSplit(0);mode=0;start=t;
 document.body.classList.remove('people');document.body.classList.add('souls');
 $('#gallery').insertBefore($('#soulsGrid'),$('.library').nextElementSibling);
 $('aside h2').textContent='Animated drawings';
 $('#filters').replaceChildren();$('.states').replaceChildren(...buttons);
 buttons.forEach((b,j)=>{b.style.setProperty("--tone",customInk[j]?.[1]||souls[Math.floor(j/5)][3]);b.hidden=false;if(!b.hidden){b.lastChild.textContent=soulMoves[j];b.querySelector('path').setAttribute('d',faces[j])}});
 $('.states').scrollTop=0;$('#souls').setAttribute('aria-pressed',true);$('#people').setAttribute('aria-pressed',false);$('#geometry').setAttribute('aria-pressed',false);pickSoul(n)
}
let hoveringArt=null;
const soulCards=[];
$('#souls').onclick=()=>selectSouls(6);

$('#total').textContent=newChoices.length+oldChoices.length+soulCards.length+2;
$('#figureCount').textContent=newChoices.length;$('#shapeCount').textContent=oldChoices.length;
function catalogue(){
 soulCards.forEach((b,j)=>b.setAttribute("aria-pressed",ascii&&mode===j));
 newChoices.forEach((b,j)=>b.setAttribute('aria-pressed',stick&&j===index));
 oldChoices.forEach((b,j)=>b.setAttribute('aria-pressed',!anime&&!ascii&&!stick&&j===index));
}
const groups=['All','New 40','Weather','Travel','Music','Daily','Sports','Classic'];
let group=2;
function rangeFor(g){if(!stick)return shapeGroups[g].slice(1);return g===0?[0,100]:g===1?[60,100]:g===7?[0,60]:[60+(g-2)*8,68+(g-2)*8]}
function filterMoves(g){
 group=g;const [lo,hi]=rangeFor(g);
 buttons.forEach((b,j)=>b.hidden=j<lo||j>=hi);
 [...$('#filters').children].forEach((b,j)=>b.setAttribute('aria-pressed',j===g));
 $('.states').scrollTop=0;$('#count').textContent=(hi-lo)+' / 100';
}
function mountGroups(){ $('#filters').replaceChildren();(stick?groups:shapeGroups.map(g=>g[0])).forEach((name,j)=>{let b=document.createElement('button');b.textContent=name;b.onclick=()=>{tour=false;paused=false;filterMoves(j);state(j===0?32:rangeFor(j)[0])};$('#filters').append(b)});}
function selectSet(people){crew.leave();
 $('aside h2').textContent='Expressions & moves';ascii=false;document.body.classList.remove('souls');$('#souls').setAttribute('aria-pressed',false);updateCamera();
 stick=people;index=0;shapes=stick?figures:original;mountGroups();$('#scenery').innerHTML='';$('#accents').innerHTML='';$('#gallery').insertBefore(stick?$('#figuresGrid'):$('#shapesGrid'),$('.library').nextElementSibling);
 document.body.classList.toggle('people',stick);
 $('#people').setAttribute('aria-pressed',stick);$('#geometry').setAttribute('aria-pressed',!stick);
 buttons.forEach((b,i)=>{b.hidden=!stick&&i>=32;b.lastChild.textContent=stick?humanModes[i]:shapeNames[i];b.querySelector('path').setAttribute('d',(stick?gestureIcons[i]:i>=68?gestureIcons[i<92?i-8:[84,86,89,90,92,94,95,99][i-92]]:shapeIcons[i-32])||faces[i])});
 $('.states').replaceChildren(...(stick?[...buttons.slice(32,36),...buttons.slice(50),...buttons.slice(36,50),...buttons.slice(0,32)]:[...buttons.slice(32),...buttons.slice(0,32)]));
 filterMoves(people?2:1);previousPose=transitionPose=null;
 for(let e of [$('#eyeL'),$('#eyeR')])e.setAttribute('fill',stick?ink:'white');
 tour=false;depth=mergeFrom=0;layoutSplit(0);jump=-5;state(stick?60:32);choose(stick?5:50);
}
const buttons=modes.map((name,i)=>{let b=document.createElement('button');b.className='state';b.innerHTML='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2.4"><path d="'+faces[i]+'"/></svg>'+name;b.onclick=()=>{tour=false;paused=false;state(i)};$('.states').append(b);return b});
function choose(i){if(ascii){pickSoul(i);return}updateCamera();
 
 index=(i+shapes.length)%shapes.length;
 let [n,c,art]=shapes[index];$('#body').innerHTML=art;$('#body').setAttribute('fill',c);
 camera.setAttribute('aria-label',n+' character');$('#scene').setAttribute('aria-label',n+' character');catalogue();swap=t;refresh();
}
function refresh(){if(anime){crew.show();return}if(ascii){
 if(!tour)nightOnly=false;
 $('#nightPlay').textContent=nightOnly?'Stop 15':'Play new 15';
 $('#chapter').value=index;
 const grid=$('.states'),item=buttons[mode],delta=item.getBoundingClientRect().top-grid.getBoundingClientRect().top;
 if(delta<0||delta+item.offsetHeight>grid.clientHeight)grid.scrollTop+=delta-60;
 $('#tag').innerHTML=worldNames[index]+' <span> / '+soulMoves[mode]+'</span>';$('#hint').textContent='Tap for the next drawing';
 $('#count').textContent=(mode+1)+' / 100';
 $('#pause').innerHTML=icon(paused?'play':'pause');$('#pause').setAttribute('aria-label',paused?'Resume motion':'Pause motion');
 $('#tour').innerHTML=icon(tour&&!nightOnly?'stop':'play')+(tour&&!nightOnly?'Stop preview':'Play all');$('#voice').innerHTML=icon(playing?'stop':'audio')+(playing?'Stop voice':'React to voice');
 camera.setAttribute('aria-label',soulMoves[mode]);
 buttons.forEach((b,j)=>b.setAttribute('aria-pressed',j===mode));return}$('#hint').textContent=!stick&&mode===17?'Tap to merge back into one':'Tap the character to make it jump';$('#tag').innerHTML=shapes[index][0]+' <span> / '+(stick?humanModes:shapeNames)[mode]+'</span>';$('#count').textContent=tour?(mode+1)+' / '+(stick?humanModes.length:shapeNames.length):(rangeFor(group)[1]-rangeFor(group)[0])+' / 100';$('#pause').innerHTML=icon(paused?'play':'pause');$('#pause').setAttribute('aria-label',paused?'Resume motion':'Pause motion');$('#tour').innerHTML=icon(tour?'stop':'play')+(tour?'Stop preview':'Play all moves');$('#voice').innerHTML=icon(playing?'stop':'audio')+(playing?'Stop voice':'Try voice');buttons.forEach((b,j)=>b.setAttribute('aria-pressed',j===mode))}
function stopVoice(){playing=false;audio.pause();audio.currentTime=0}
const flock=$('#actor'), replicas=[];
let depth=0,mergeFrom=0,mergeAt=0,mergeTime=0;
const smooth=x=>x*x*(3-2*x);
function layoutSplit(d){
  const level=Math.floor(d), f=smooth(d-level), count=2**Math.ceil(d);
  while(flock.childElementCount>count)flock.lastElementChild.remove();
  for(let i=flock.childElementCount;i<count;i++){
    if(!replicas[i]){
      const copy=document.createElementNS('http://www.w3.org/2000/svg','use');
      copy.setAttribute('href','#'+SPRITE);replicas.push(copy);
    }
    flock.append(replicas[i]);
  }
  if(!d){replicas[0].removeAttribute('transform');return}
  const sizes=[1,.61,.486,.315,.243,.157,.121,.078,.0605];
  const size=sizes[level]+((sizes[level+1]??sizes[level])-sizes[level])*f;
  for(let i=0;i<count;i++){
    let x=0,y=0;
    for(let k=0;k<Math.ceil(d);k++){
      const sign=(i>>k)&1?1:-1, amount=sign*(k===level?f:1)/2**(k>>1);
      if(k%2)y+=amount*76;else x+=amount*94;
    }
    replicas[i].setAttribute('transform','translate('+x+' '+y+') scale('+size+')');
  }
}
layoutSplit(0);
function state(i){lastPaint=-1;if(anime){crew.change(i);return}if(ascii){mode=(i+100)%100;index=Math.floor(mode/5);start=t;catalogue();refresh();return}if(buttons[i].hidden)filterMoves(stick?(i<60?7:2+Math.floor((i-60)/8)):shapeGroups.findIndex((g,k)=>k>=2&&i>=g[1]&&i<g[2]));
if(tour){const b=buttons[i],list=$('.states');list.scrollTop+=b.getBoundingClientRect().top-list.getBoundingClientRect().top-54}
if(stick){transitionPose=previousPose;jump=-5}if(!stick&&mode===17&&i!==17){mergeFrom=depth;mergeAt=t;mergeTime=.22+.095*depth}
if(!stick&&mode===17&&i===17){refresh();return}
if(playing)stopVoice();mode=i;start=t;refresh()}
$('#prev').innerHTML=icon('left');$('#next').innerHTML=icon('right');
$('#prev').onclick=()=>anime||ascii?state(mode-1):choose(index-1);$('#next').onclick=()=>anime||ascii?state(mode+1):choose(index+1);
$('#pause').onclick=()=>{paused=!paused;if(playing){if(paused)audio.pause();else audio.play()}refresh()};
const nightSlots=Array.from({length:15},(_,j)=>75+j);let activeSeries=wildSlots,nightOnly=false;
$('#nightPlay').onclick=()=>{if(tour&&nightOnly){tour=false;nightOnly=false;refresh();return}activeSeries=wildSlots;nightOnly=true;tour=true;paused=false;state(wildSlots[0])};
$('#tour').onclick=()=>{tour=nightOnly||!tour;nightOnly=false;paused=false;state(0)};
$('#voice').onclick=async()=>{if(playing){stopVoice();if(ascii)refresh();else state(0);return}tour=false;paused=false;if(!ascii)state(3);try{if(!ac){ac=new AudioContext;an=ac.createAnalyser();an.fftSize=1024;bytes=new Uint8Array(an.fftSize);source=ac.createMediaElementSource(audio);source.connect(an);an.connect(ac.destination)}await ac.resume();await audio.play();playing=true;refresh()}catch{$('#hint').textContent='Sound unavailable · showing a silent preview'}};
audio.onended=()=>{playing=false;if(ascii)refresh();else state(0)};
document.addEventListener('keydown',e=>{if(e.target.matches('select,input'))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();anime||ascii?state(mode+(e.key==='ArrowRight'?1:-1)):choose(index+(e.key==='ArrowRight'?1:-1))}});
camera.onclick=()=>{paused=false;if(anime||ascii){tour=false;state(mode+1);return}if(stick){tour=false;state(34);jump=t;return}if(!stick&&mode===17){tour=false;state(0)}else{jump=t;refresh()}};
camera.onpointermove=e=>{let r=e.currentTarget.getBoundingClientRect();px=(e.clientX-r.left)/r.width*2-1;py=(e.clientY-r.top)/r.height*2-1};
camera.onpointerleave=()=>px=py=0;
const z={x:0,y:0,a:0,sx:1,sy:1,dx:0,dy:0,h:30,w:14,curve:0,slant:0,m:0,wink:0};
function eye(side){let w=z.w,h=z.h,curve=z.curve,dy=z.slant*side,x=side*29;if(side>0){h*=1-.92*z.wink;curve-=9*z.wink;w+=4*z.wink}return 'M'+(x-w)+' '+(-dy)+'C'+[x-w,-h*1.333+curve-dy,x+w,-h*1.333+curve+dy,x+w,dy].join(' ')+'C'+[x+w,h*1.333+curve+dy,x-w,h*1.333+curve-dy,x-w,-dy].join(' ')+'Z'}
let cardTime=-1;
function frame(now){
if(hoveringArt&&!paused&&now-cardTime>65){hoveringArt(now/1000);cardTime=now}
let dt=last?min(.06,(now-last)/1000):.016;last=now;if(!paused)t+=dt;else dt=0;
if(anime){if(tour&&t-start>(mode===20?8:3.1)){if(mode===crew.length-1)tour=false;state(mode+1)}crew.render(t);requestAnimationFrame(frame);return}
if(ascii){if(tour&&t-start>(mode===98?5.4:3.8)){if(nightOnly){const j=activeSeries.indexOf(mode);if(j<0||j===activeSeries.length-1){tour=false;nightOnly=false;refresh()}else state(activeSeries[j+1])}else{if(mode===99)tour=false;state((mode+1)%100)}}drawPreview();requestAnimationFrame(frame);return}
if(stick&&mode===34&&jump===start&&t-start>1.16)state(0);

if(tour&&t-start>(stick&&mode>=32?3.9:!stick&&mode===17?7.2:2.65)){if(mode===(stick?humanModes.length-1:shapeNames.length-1)){tour=false;state(0)}else state(mode+1)}
let u=t-start,f=sin(t*2.35),q={x:0,y:-4+8*f,a:1.6*sin(t*1.6),sx:1,sy:1,dx:px*14,dy:py*10,h:30,w:14,curve:0,slant:0,m:0,wink:0},fx='',c=$('.stage').classList.contains('dark')?'#c2d7ff':'#405782';
if(t>blinkAt){eyeTime=t;blinkAt=t+2.25+Math.random()*3.2}
let b=t-eyeTime,bl=b>=0&&b<.19?sin(PI*b/.19):0;
if(stick){humanFrame(u,dt,bl);drawPreview();requestAnimationFrame(frame);return}
if(mode===1){q.a=-11+2*f;q.dx=-10+px*10;q.dy=-3;q.h=35;q.y=-8+3*f;for(let i=0;i<2;i++){let p=(u*.95+i*.5)%1;fx+='<path opacity="'+(sin(PI*p)*.82)+'" transform="translate('+(p*26)+' 0)" d="M135 -45q22 30 0 60"/>'}}
if(mode===2){q.a=8+3*f;q.dx=13+5*sin(2*t);q.dy=-19;q.h=23;q.slant=4;for(let i=0;i<3;i++)fx+='<circle fill="'+c+'" stroke="none" cx="'+(100+22*i)+'" cy="'+(-108-9*i-4*sin(5*t-i))+'" r="'+(4+1.6*i)+'"/>'}
if(mode===3){let level=max(0,sin(u*15)+.43*sin(u*29))*.66;if(playing){level=voiceLevel()}amp+=(level-amp)*(1-exp(-dt*30));q.m=amp;q.y=-4+3*f-amp*4;q.sy=1+amp*.021;q.sx=1-amp*.015;q.dy=-6}
if(mode===4){q.h=6;q.w=20;q.curve=-23;q.a=sin(5*t)*5;q.dy=-2}
if(mode===5){q.h=17;q.w=12;q.slant=9;q.dy=17;q.y=18+3*f;q.sx=1.065;q.sy=.934;q.a=-5}
if(mode===6){q.h=40;q.w=19;q.dy=-6;q.y=-17+4*f;q.sy=1.07;q.sx=.96;fx='<path d="M-98 -107l-17-20M-68 -127l-5-23M-120 -79l-21-9"/>'}
if(mode===7){q.h=4;q.w=18;q.curve=10;q.sy=.918+.026*sin(t*1.9);q.sx=1.05-.017*sin(t*1.9);q.y=26-3*sin(t*1.9);q.a=-6;q.dy=12;for(let i=0;i<3;i++){let x=(u*.42+i/3)%1;fx+='<path opacity="'+sin(x*PI)+'" transform="translate('+(101+35*x)+' '+(-57-84*x)+') scale('+(x+.44)+')" d="M0 0h13L0 14h13"/>'}}
const beat=sin(u*6),pulse=abs(beat);
if(mode===8){q.x=44*beat;q.y=7-29*pulse;q.a=18*beat;q.dx=9*cos(u*6);q.sy=.91+.15*pulse;q.sx=1.09-.13*pulse;q.h=20;q.curve=-9}
if(mode===9){q.wink=min(1,max(0,2*sin(4*u-.4)));q.a=-12*q.wink;q.dy=-6*q.wink;let r=q.wink*17;fx='<path fill="'+c+'" stroke="none" transform="translate(122 -89) scale('+r+')" d="M0-1Q.1-.1 1 0Q.1.1 0 1Q-.1.1-1 0Q-.1-.1 0-1"/>'}
if(mode===10){q.a=10;q.h=18;q.dx=9*sin(3*u);q.dy=16;q.y=10+3*f;q.sy=.94;q.sx=1.04}
if(mode===11){q.h=5;q.w=18;q.curve=-20;q.m=.38+.61*abs(sin(9*u));q.y=5-19*q.m;q.a=6*beat;q.sy=.93+.13*q.m;q.sx=2-q.sy;q.dy=-7}
if(mode===12){q.x=27*beat;q.y=10*cos(u*6);q.a=-19*beat;q.dx=-10*beat;q.dy=9*cos(u*6);q.h=14;q.slant=12;for(let i=0;i<3;i++){let a=u*4+i*2*PI/3;fx+='<path transform="translate('+106*cos(a)+' '+(-145+17*sin(a))+') rotate('+u*95+')" d="M-7 0H7M0-7V7"/>'}}
if(mode===13){let n=max(0,sin(u*4))**2;q.dy=22*n-6;q.h=29-20*n;q.sy=1-.12*n;q.sx=1+.06*n;q.y=14*n-5;q.a=-4}
if(mode===14){let p=u%2.25,r=exp(-(((p-.78)/.38)**2)),s=exp(-(((p-1.22)/.13)**2));q.y=23*s-15*r;q.sy=1+.09*r-.23*s;q.sx=1-.06*r+.18*s;q.dy=14*s-13*r;q.h=30-26*s-13*r;q.m=.7*r;q.a=11*r-12*s;if(p>1.17&&p<1.65){let j=(p-1.17)/.48;fx='<path opacity="'+(1-j)+'" transform="translate('+(100+j*42)+' '+(60+j*24)+')" d="M0 0l20-4M0 12l18 11M-8 20l5 17"/>'}}
if(mode===15){q.h=6;q.w=18;q.curve=-20;q.a=10*sin(4*u);q.y=9-47*abs(sin(4*u));q.sy=1-.1*cos(8*u);q.sx=2-q.sy;for(let i=0;i<20;i++){let p=(u*.75+i*.137)%1;fx+='<path opacity="'+sin(PI*p)+'" stroke="'+shapes[i%shapes.length][1]+'" transform="translate('+((i%2?1:-1)*(96+99*p+18*sin(i)))+' '+(52-779*p*(1-p)+24*cos(i))+') rotate('+(i*38+520*p)+')" d="M0-4V4"/>'}}
let phase=(u%2.1)/2.1, swell=sin(PI*phase)**2,turn=0;
if(mode===16){let r=min(1,max(0,(phase-.1)/.75));turn=360*r*r*(3-2*r);q.y=-37*sin(PI*r);q.h=29-22*sin(PI*r);q.sx=q.sy=1-.12*sin(PI*r)}
if(mode===17){
 const a=u%7.2;
 depth=a<4.4?a/.55:a<4.85?8:8*max(0,1-(a-4.85)/2.05);
 depth=min(8,depth);
 q.y=-5+2*f;q.a=0;q.h=29;q.dx*=.5;q.dy*=.5;
}else if(depth>0){
 depth=mergeFrom*(1-smooth(min(1,(t-mergeAt)/mergeTime)));
}
if(mode===18){let hide=min(1,swell*1.45);q.y=128*hide;q.sy=1-.92*hide;q.sx=1-.62*hide;q.dy=-18*hide;q.h=30-24*hide}
if(mode===19){q.x=79*sin(3*u);q.y=-16-28*sin(6*u);q.a=14*cos(3*u);q.dx=11*cos(3*u);q.sy=q.sx=.89;for(let i=0;i<3;i++){let a=u-.12*(i+1);fx+='<circle cx="'+79*sin(3*a)+'" cy="'+(93-27*sin(6*a))+'" r="'+(6-i*2)+'" fill="'+c+'" stroke="none" opacity=".55"/>'}}
if(mode===20){q.x=5*sin(46*u);q.h=37;q.w=18;q.m=.48;q.dy=-7;q.y=11;q.a=3*sin(32*u);q.sx=.94;q.sy=.94;fx='<path d="M-128-53l-12-19 9-12-12-15M124-51l13-14-10-15 12-15"/>'}
if(mode===21){q.slant=-14;q.h=13;q.w=18;q.y=12+4*f;q.dy=9;q.sx=1.05;q.sy=.95;q.x=3*sin(41*u)*swell;fx='<path stroke="#f55142" d="M98-132q0 17-17 17m26-17q0 17 17 17m-26 9q0-0-17 0q17 0 17 17m9 0q0-17 17-17"/>'}
if(mode===22){let e=abs(sin(8*u));q.y=12-52*e;q.a=10*sin(8*u);q.sy=.86+.19*e;q.sx=2-q.sy;q.h=33;q.m=.69*e;for(let i of [-1,1])fx+='<path transform="translate('+i*132+' '+(-77-24*e)+') scale('+(.55+e*.55)+')" fill="#ffad20" stroke="none" d="M0-24Q2-2 18 0Q2 2 0 24Q-2 2-18 0Q-2-2 0-24"/>'}
const cycle=2*PI*phase;
if(mode===23){q.h=6;q.w=18;q.curve=-19;q.a=7*sin(cycle);q.y=-14*swell;for(let i=0;i<4;i++){let p=(phase+i*.25)%1;fx+='<path fill="#fa4884" stroke="none" opacity="'+sin(PI*p)+'" transform="translate('+((i%2?1:-1)*(104+31*p+10*sin(7*p)))+' '+(12-174*p)+') scale('+(.55+p)+')" d="M0 12C-32-8-8-21 0-9C8-21 32-8 0 12"/>'}}
if(mode===24){q.a=11*sin(5*u);q.y=-7-11*pulse;q.m=.25+.7*abs(sin(10*u));q.dy=-7;q.h=6;q.curve=14;for(let i=0;i<3;i++){let p=(u*.76+i/3)%1;fx+='<g opacity="'+sin(p*PI)+'" transform="translate('+(106+55*p)+' '+(-30-114*p)+') rotate('+15*sin(8*p)+')"><ellipse rx="7" ry="4" fill="'+c+'"/><path d="M6 0V-23l10 4"/></g>'}}
if(mode===25){q.x=88*sin(cycle);q.y=-8+41*cos(cycle);q.sx=q.sy=.79+.13*cos(cycle);q.a=-13*sin(cycle);q.dx=11*cos(cycle);for(let i=1;i<=9;i++){let a=cycle-i*.2;fx+='<circle fill="'+shapes[index][1]+'" stroke="none" opacity="'+(.6-.06*i)+'" cx="'+88*sin(a)+'" cy="'+(-8+41*cos(a))+'" r="'+(10-i)+'"/>'}}
if(mode===26){let r=min(1,swell*1.35);q.dy=32*r;q.h=30-26*r;q.curve=10*r;q.y=36*r;q.sy=1-.29*r;q.sx=1+.09*r;q.a=5*r}
if(mode===27){q.x=5*sin(58*u);q.a=3*sin(47*u);q.h=9;q.slant=6;q.sx=.91;q.sy=.96;q.y=9;for(let d of [-1,1])fx+='<path transform="translate('+(d*(128+4*cos(41*u)))+' 0) scale('+d+' 1)" stroke="#4aaaf5" d="M0-46l12 22-12 22 12 22-12 22M21-28l8 17-8 17 8 17"/>'}
if(mode===28){let r=sin(cycle);q.x=100*r;q.a=22*r;q.dx=16*r;q.h=14+18*abs(r);q.y=21-36*abs(r);q.sx=q.sy=.83+.12*abs(r);q.wink=max(0,cos(cycle))**6}
if(mode===29){let d=Math.tanh(4*sin(cycle)),speed=1-d*d;q.x=108*d;q.a=15*cos(cycle);q.sx=.87+.35*speed;q.sy=.87-.22*speed;q.dx=11*cos(cycle);q.h=26-17*speed;for(let i=-1;i<=1;i++)fx+='<path opacity="'+speed+'" transform="scale('+Math.sign(cos(cycle))+' 1)" d="M-116 '+i*27+'h-'+(i?47:75)+'"/>'}
if(mode===30){q.m=.38+.25*pulse;q.dx=9;q.a=-8;q.dy=-6;for(let i=0;i<6;i++){let p=(u*.48+i/6)%1;fx+='<circle cx="'+(55+102*p+15*sin(9*p+i))+'" cy="'+(54-210*p)+'" r="'+(6+18*p)+'" opacity="'+sin(PI*p)+'" stroke="#51b9ef" stroke-width="3"/>'}}
if(mode===31){q.h=7;q.curve=-18;q.w=18;q.y=-22*swell;q.a=6*beat;for(let i=0;i<3;i++){let p=(phase+i/3)%1;for(let j=0;j<10;j++){let a=j*PI/5,r=62*(1-(1-p)**3);fx+='<path stroke="'+['#ff6186','#f3ab1c','#399be9'][i]+'" opacity="'+(1-p)+'" transform="translate('+((i-1)*142)+' '+((i===1?-150:-96)+39*p*p)+') rotate('+(a*180/PI)+')" d="M'+r+' 0h'+(14*(1-p))+'"/>'}}}
if(mode>=32){let action=shapeAction(mode,u,q);fx=action.front;turn=action.angle;$('#scenery').innerHTML=action.back}else if($('#scenery').childElementCount)$('#scenery').replaceChildren();
if(!stick&&index===36){for(let [i,g] of [...$('#body').children].slice(0,2).entries()){let wave=sin(t*4.4+i*2.4);g.querySelector('.curl').setAttribute('d','M66 21Q99 '+(106+10*wave)+' 125 '+(48+21*wave));g.querySelector('.arm').setAttribute('d','M45 31Q56 99 '+(83+7*wave)+' '+(99-9*wave));g.querySelector('.tip').setAttribute('d','M17 37Q8 93 '+(29-8*wave)+' 112')}}
if(depth>0||flock.childElementCount>1)layoutSplit(depth);
if(![4,7,11,15].includes(mode)){q.h*=1-.91*bl;q.w+=3*bl}

let v=t-jump;if((mode===4||mode===34)&&v>1.06)v=u%1.12;
if(depth===0&&v>=0&&v<1.06){let p=max(0,min(1,(v-.13)/.68)),lift=4*p*(1-p),squish=exp(-(((v-.1)/.065)**2))+.86*exp(-(((v-.82)/.06)**2));q.y+=-47*lift+16*squish;q.sy+=.065*lift-.15*squish;q.sx+=.15*squish-.045*lift}
for(let k in z)z[k]+=(q[k]-z[k])*(1-exp(-dt*(k==='h'?39:k==='m'?30:16)));
let [name,color,art,x,y,scale,angle=0]=shapes[index],h=t-swap,pop=1-.14*exp(-h*9)*cos(h*16);
$('#actor').setAttribute('transform','translate('+z.x+' '+z.y+') rotate('+(z.a+turn)+') scale('+z.sx*pop+' '+z.sy*pop+')');
$('#face').setAttribute('transform','translate('+(x+z.dx*scale)+' '+(y+z.dy*scale)+') rotate('+angle+') scale('+scale+')');
$('#eyeL').setAttribute('d',eye(-1));$('#eyeR').setAttribute('d',eye(1));
$('#blush').setAttribute('opacity',(mode===10||mode===23||mode===53)?.8*min(1,u*3):0);$('#mouth').setAttribute('rx',z.m<.035?0:12+z.m*6);$('#mouth').setAttribute('ry',z.m<.035?0:2+z.m*13);
$('#shadow').setAttribute('cx',z.x);$('#shadow').setAttribute('rx',max(25,79+z.y*.54+min(1,depth)*69));$('#shadow').setAttribute('opacity',[76,77,79].includes(mode)?0:(.155+z.y*.0016)/(1+depth*.45));$('#accents').setAttribute('stroke',c);if(!paused)$('#accents').innerHTML=fx;
drawPreview();requestAnimationFrame(frame)}
$('#people').onclick=()=>selectSet(true);$('#geometry').onclick=()=>selectSet(false);
$('#anime').onclick=()=>crew.enter(0);$('#maple').onclick=()=>crew.enter(1);$('#cowCard').onclick=()=>{crew.enter(1);$('#preview').scrollIntoView({block:'start'})};$('#crewCard').onclick=()=>{crew.enter();$('#preview').scrollIntoView({block:'start'})};
function openReviewMove(){
 const q=new URLSearchParams(location.search),set=q.get('set');
 const number=(s,n)=>/^\d{1,3}$/.test(s||'')&&Number(s)<n?Number(s):0;
 let item=number(q.get('item'),100),move=number(q.get('move'),100);
 if(set==='shapes'||set==='stick-figures'){
  selectSet(set==='stick-figures');filterMoves(0);choose(item);state(move);
 }else if(set==='ascii-souls'){selectSouls(Math.floor(item/5));state(item)}
 else if(set==='rin'||set==='maple'){crew.enter(set==='maple'?1:0);state(number(q.get('move'),20))}
 else return;
 framing='scene';updateCamera();tour=false;paused=false;
}
resizeView();swap=-5;

 const stage = $('.stage');
 stage.classList.toggle('dark', !!options.dark);
 if (options.interactive) root.classList.add('gm-interactive');
 const SETS = ['shapes', 'stick-figures', 'ascii-souls', 'painted'];
 function show(o) {
  previewSize = Math.max(32, Math.round(o.size || previewSize));
  if (o.set === 'painted') {
   crew.leave(); ascii = stick = false;
   const which = o.character === 'maple' ? 1 : 0;
   crew.enter(which); if (o.rig) crew.loadRig(o.rig);
   tour = false; state(o.move || 0);
  } else if (o.set === 'ascii-souls') {
   selectSouls(Math.floor((o.item || 0) / 5)); state(o.item || 0);
  } else {
   selectSet(o.set === 'stick-figures'); filterMoves(0); choose(o.item || 0); state(o.move || 0);
  }
  tour = false; framing = o.view || 'full'; previewSize = Math.max(32, Math.round(o.size || previewSize));
  resizeView(); updateCamera(); lastPaint = -1;
 }
 if (!SETS.includes(options.set)) throw new Error('unknown avatar set');
 show(options);
 const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
 paused = !!options.paused || (reduced && !options.ignoreReducedMotion);
 requestAnimationFrame(frame);
 const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(e => { visible = e.some(x => x.isIntersecting); }) : null;
 io?.observe(host);
 return {
  /** The move to play now (its slot in the set's list). ASCII Souls have one animation per drawing: ignored. */
  setMove(i) { if (destroyed || ascii) return; if (anime) { if (mode !== i) crew.change(i); } else if (mode !== i || stick) { if (mode !== i) state(i); } },
  get move() { return mode; },
  /** head | half | full | scene */
  setView(v) { if (destroyed) return; framing = v; updateCamera(); lastPaint = -1; if (anime) crew.render(t); },
  setSize(px) { if (destroyed) return; previewSize = Math.max(32, Math.round(px)); resizeView(); },
  setPaused(v) { paused = !!v; },
  setDark(v) { stage.classList.toggle('dark', !!v); },
  /** speaking(): this agent's voice plays now; level(): its loudness 0-1. */
  setVoice(speaking, level) { speakingNow = speaking; voiceLevel = level; },
  /** A small hop (Shapes and Stick Figures), as a tap does in the demo. */
  /** The still picture of a Shapes or Stick Figures character (SVG markup made by the engine itself). */
  stillSvg(set, i) { return (set === 'stick-figures' ? newChoices : oldChoices)[i]?.svg ?? ''; },
  hop() { if (!anime && !ascii) { jump = t; } },
  get ready() { return anime ? crew.ready : true; },
  get failed() { return anime ? crew.failed : false; },
  destroy() { destroyed = true; clearTimeout(timer); window.cancelAnimationFrame(raf); io?.disconnect(); root.remove(); },
 };
}
