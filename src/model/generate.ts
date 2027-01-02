import { domainOf, friendlyName } from '@/ha/derive'
import { idName } from '@/ha/names'
import type { Entities, HaArea, HaFloor, HaRegistry, HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { lower, t } from '@/i18n'
import { bindingsOf, isSocketEntity, TV_BACKLIGHT, withBinding } from './bindings'
import { CATALOG, CONSOLE_LEN, doorWidth, garageDoorWidth, isWallOpening, OPENING_FULL_H, STANDARD_DOOR_WALL_MIN, STRIP_SIZES, stripWidth } from './catalog'
import { APERTURE_INSET, besideDoor, doorSides, frontDoor, inRoom, isAperture, isOutdoor, rectBounds, roomAt, shiftRoom, WALL_IN, wallRuns, type Side, type WallRun } from './geometry'
import { deviceRoles, partsOf } from './deviceParts'
import { connectRooms, doorAt, doorOn, foldName, keywords as kw, nameText, plainName, ROOM_WORDS, sharedWalls, thingText } from './doors'
import { isHomeStore, powerRole } from './energy'
import { planHouse, type FloorWish, type Wish } from './housePlan'
import { fitUnits, kitchenRuns } from './kitchen'
import { isSoil, plantName, potsOf } from './plants'
import { FLOOR_HEATING, joins, namedExtra, namedKind } from './recognize'
import { blocksDoor, CEILING, checkItem, DESK_ONLY, footprints, isWallMounted, layerOf, SURFACE_Y, surfaceAt } from './rules'
import { uid } from './ids'
import { U_SIZE } from './stairs'
import type { FloorMaterial, Item, ItemKind, Layout, Rect, Room } from './types'

/*
 * "Build from Home Assistant": rooms from areas, items from entities.
 * The goal is not a perfect plan but a reasonable start that the user fixes within minutes in the 3D edit mode.
 * The rules are in CLAUDE.md, section "Automatic plan (generate.ts)".
 */

type RoomType = 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'entrance' | 'office' | 'other' | 'garage' | 'garden' | 'balcony' | 'terrace'

/* ---------- keywords ---------- */

/*
 * Rooms and devices are recognized from their names (as nameText: lower case, each name with and without its accents). The
 * keywords are data, not UI text: Turkish and English first, then common words in de, es, fr, it, nl, pl, pt, ru, ja, ko,
 * zh, hi, sl. The first matching test wins, so mind the order in roomType and kindFor when adding a word. Machines and
 * special devices (a heat pump, a parcel box, the door of a fridge) are recognized first, by the table in recognize.ts.
 */

/** Joins keyword patterns into one regex */
const any = (...r: RegExp[]) => kw(new RegExp(r.map((x) => x.source).join('|')))

const GARAGE = kw(/garaj|garage|garaje|cochera|autorimessa|garaż|garaz|гараж|ガレージ|車庫|차고|车库|गैराज/)
const PARKING = kw(/otopark|carport|parking|aparcamiento|estacionamiento|parcheggio|parkeerplaats|стоянка|駐車場|주차장|停车场|पार्किंग|parkirisc|nadstres|avtomobilska lopa/)
const BALCONY = kw(/balkon|balcony|balc[oó]n|varanda|балкон|バルコニー|ベランダ|발코니|베란다|阳台|बालकनी|\bloza\b/)
const TERRACE = kw(/teras|terrace|terras|terraz|terraç|taras|veranda|patio|терраса|веранда|テラス|테라스|露台|天台|टैरेस/)
const GARDEN = kw(/bahçe|bahce|garden|yard|avlu|garten|jard[ií]n|jardim|giardino|tuin|ogród|ogrod|сад|двор|庭|정원|마당|花园|院子|बगीचा|बाग|\bvrt(u|a|ni|na|no|ne)?\b|dvorisc|zunanjost/)
const LAWN = kw(/çim|cim|lawn|rasen|c[eé]sped|pelouse|gazon|trawnik|relvado|gramado|газон|芝生|잔디|草坪|लॉन|\btrat[aeo]\b|zelenic/)

const TV = kw(/\btv\b|televizyon|televis|télévis|telewizor|fernseher|телевизор|テレビ|티비|텔레비전|电视|टीवी/)
const CONSOLE = kw(/playstation|ps5|xbox|konsol|consol|nintendo|консоль|ゲーム機|게임기|콘솔|游戏机|कंसोल|konzol/)
const MONITOR = kw(/monitör|monitor|bildschirm|монитор|モニター|모니터|显示器|मॉनिटर|racunalniski zaslon/)
const CAMERA = kw(/kamera|camera|cámara|camara|caméra|câmera|камера|カメラ|카메라|摄像头|摄像机|监控|कैमरा/)
const DESK = kw(/masa|desk|schreibtisch|escritorio|bureau|scrivania|biurk|mesa|デスク|책상|书桌|डेस्क|मेज़|pisaln[aei]|\bmiz[aeio]\b|namizn/)
const BABY = kw(/bebek|baby|bebé|bebe|bébé|neonat|niemowl|детск|ベビー|아기|베이비|婴儿|宝宝|बेबी|dojenc|otrosk/)
/** Ultra short throw projectors that stand in front of the wall */
const LASER_PROJECTOR = /\bpx[1-3][- ]?(pro|se)\b|\b(laser|trichroma)[- ]?(tv|cinema|projector|projektor|beamer)/i
const PROJECTOR = kw(/projeksiyon|projector|projektor|beamer|proyector|projecteur|proiettore|projetor|проектор|プロジェクター|프로젝터|投影仪|प्रोजेक्टर/)
const SCREEN = kw(/projection|screen|leinwand|pantalla|écran|ecran|schermo|scherm|ekran|экран|スクリーン|스크린|幕布|स्क्रीन|\bplatno/)
const SPEAKER = kw(/hoparlör|hoparlor|speaker|lautsprecher|altavoz|bocina|enceinte|haut-parleur|altoparlante|luidspreker|głośnik|glosnik|alto-falante|колонк|динамик|スピーカー|스피커|音箱|扬声器|स्पीकर|zvocnik/)
const COMPUTER =
  kw(/bilgisayar|comput|\bpc\b|imac|mac mini|macbook|laptop|notebook|rechner|ordenador|ordinateur|komputer|компьютер|ноутбук|パソコン|コンピュータ|컴퓨터|노트북|电脑|计算机|笔记本|कंप्यूटर|लैपटॉप|racunalnik|prenosnik/)
const LAPTOP = kw(/macbook|laptop|dizüstü|dizustu|notebook|portátil|portatil|portable|ноутбук|ノートパソコン|ノートpc|노트북|笔记本|लैपटॉप|prenosnik/)

const DIFFUSER = kw(/difüzör|difuzor|diffuser|diffusor|diffuseur|diffusore|difusor|dyfuzor|диффузор|ディフューザー|디퓨저|香薰|扩香/)
/** Not every word that ends in led: "enabled", "installed" */
const LED_STRIP = kw(/\bled|\b(w|tv|a?rgb[wc]*)leds?\b|strip|şerit|streifen|ruban|striscia|taśma|лента|テープライト|스트립|灯带|\btrak(ovi)?\b/)
const WALL = kw(/wall|duvar|wand|pared|mural|parete|muur|ścienn|scienn|настенн|壁|벽|दीवार|stensk|\bsteni?\b/)
const WALL_LIGHT = kw(/aplik|applique|aplique|wandleuchte|wandlampe|wandlamp|kinkiet|arandela|настенный светильник|ブラケットライト|벽등|壁灯|stensk[aei] (luc|svetil)/)
const MIRROR = kw(/ayna|mirror|spiegel|espejo|miroir|specchio|lustro|espelho|зеркал|ミラー|鏡|거울|镜|दर्पण|आईना|ogledal/)
/** Boxes and sticks that bring films to a television of any make */
const STREAMER = /apple ?tv|chromecast|google tv streamer|fire ?(tv|stick)|\broku\b(?! ?tv)|nvidia shield|shield (android )?tv|\bmi ?box\b|\bkodi\b|streaming ?box|stream ?tv ?box|set ?top/
const DESK_LAMP =
  kw(/masa lamba|desk lamp|schreibtischlampe|schreibtischleuchte|lámpara de escritorio|lampara de escritorio|lampe de bureau|lampada da scrivania|bureaulamp|lampka biurkowa|luminária de mesa|настольная лампа|デスクライト|台灯|डेस्क लैंप|namizn[aei] (luc|svetil|lamp)/)
const FLOOR_LAMP =
  kw(/lambader|floor lamp|stehlampe|stehleuchte|lámpara de pie|lampara de pie|lampadaire|piantana|lampada da terra|vloerlamp|staande lamp|lampa podłogowa|luminária de chão|candeeiro de pé|торшер|フロアランプ|플로어 ?램프|장스탠드|落地灯|फ्लोर लैंप|(samo)?stojec[aei] (luc|svetil|lamp)|taln[aei] (luc|svetil|lamp)/)
const FIREPLACE = kw(/şömine|somine|fireplace|kamin|chimenea|cheminée|cheminee|caminetto|haard|kominek|lareira|камин|暖炉|벽난로|壁炉|अंगीठी/)
const POOL = kw(/havuz|pool|piscin|zwembad|basen|бассейн|プール|수영장|泳池|स्विमिंग पूल|bazen/)
const STREET_LAMP =
  kw(/sokak|street|cadde|yol lamba|straßenlaterne|strassenlaterne|straßenlampe|farola|réverbère|reverbere|lampione|straatlantaarn|lantaarnpaal|latarnia uliczna|poste de luz|candeeiro de rua|уличный фонарь|街灯|가로등|路灯|स्ट्रीट लाइट|ulicn/)
const STRING_LIGHTS =
  kw(/ip ışık|ip isik|string|girland|guirlande|guirnalda|ghirlanda|fener|lantern|laterne|farolillo|lichterkette|lichtsnoer|lampion|lampki|gambiarra|гирлянд|фонар|ストリングライト|ランタン|줄조명|랜턴|串灯|灯串|灯笼|झालर|लालटेन|svetlobn[aei] verig|verig[aei] luc|\bluck[ei]\b|lampijon/)
const OUTDOOR =
  kw(/bahçe|bahce|garden|dış aydınlatma|dis aydinlatma|outdoor|veranda|teras|balkon|avlu|garten|außen|aussen|jard[ií]n|jardim|exterior|extérieur|exterieur|giardino|esterno|tuin|buiten|ogród|ogrod|zewnętrz|zewnetrz|сад|наружн|уличн|庭|屋外|정원|야외|花园|户外|बगीचा|terras|terraz|balc[oó]n|zunanj|zunaj|\bvrt(u|a|ni|na|no|ne)?\b|dvorisc|fasad|nadstres/)
const CEILING_LIGHT = kw(/plafon|ceiling light|deckenleuchte|deckenlampe|plafón|plafom|потолочн|シーリングライト|천장등|吸顶灯|छत की लाइट|stropn[aei] (luc|svetil|lamp|plos)/)
const TRACK_LIGHT = kw(/\bray\b|track|schiene|carril|binario|szynow|trilho|трек|ダクトレール|레일|轨道灯|ट्रैक|tirnic|tracn[aei] (sistem|svetil)/)
const TABLE_LAMP =
  kw(/abajur|table lamp|komodin|tischlampe|tischleuchte|nachttisch|mesita|velador|chevet|lampe de table|abat-jour|abatjour|comodino|tafellamp|nachtkast|lampka nocna|ночник|テーブルランプ|무드등|床头灯|टेबल लैंप|nocn[aei] omaric/)
const CHANDELIER =
  kw(/avize|tavan|ceiling|chandelier|kronleuchter|deckenl|lámpara de techo|de techo|de teto|lustre|plafonnier|plafond|lampadario|soffitto|kroonluchter|hanglamp|żyrandol|zyrandol|sufit|люстр|потол|シャンデリア|天井|샹들리에|천장|吊灯|吸顶灯|天花板|झूमर|lestenec|visec[aei]|\bstrop/)
const CEILING_WORDS = kw(/tavan|ceiling|decke|techo|teto|plafond|soffitto|sufit|потол|天井|천장|吊扇|吸顶|छत|\bstrop/)
const FAN = kw(/vantilatör|vantilator|\bfan\b|ventilat|ventilad|wentylat|вентилятор|扇風機|선풍기|风扇|电扇|पंखा/)
const LAMP = kw(/lamba|ışık|isik|light|lamp|licht|leuchte|\bluz\b|lámpara|lumière|lumiere|\bluce\b|światło|swiatlo|свет|ламп|ライト|照明|조명|전등|램프|灯|लाइट|बत्ती|\bluc(i|ka|ke|k)?\b|svetil/)
const BED_HEADBOARD =
  kw(/yatak başlığı|yatak basligi|başlık ışığı|headboard|kopfteil|bettkopf|cabecero|tête de lit|tete de lit|testiera|hoofdbord|zagłówek|zaglowek|cabeceira|изголовь|ヘッドボード|헤드보드|हेडबोर्ड|vzglavj|vzglavnik/)
const BEDSIDE = kw(/başucu|basucu|床头|ob postelji/)

/** Ceiling fan (its switch, its light): names with ceiling plus fan */
const CEILING_FAN =
  kw(/(tavan|ceiling)[ _-]?(vantilat|fan)|deckenventilator|plafondventilator|ventila(?:dor|teur|tore) d[ea] (?:techo|teto|plafond|soffitto)|wentylator sufitowy|потолочный вентилятор|シーリングファン|실링팬|吊扇|छत का पंखा|stropni ventilator/)

/** Indoor pan-tilt camera standing on a desk or shelf (like a Tapo C200): names with desk, baby, 360, PTZ */
const DESK_CAM = any(DESK, BABY, /360|ptz|pan.?tilt|\bc[12]\d\d\b/)

const VACUUM = kw(/süpürge|supurge|vacuum|\bstick\b|staubsauger|aspiradora|aspirador|aspirateur|aspirapolvere|stofzuiger|odkurzacz|пылесос|掃除機|청소기|吸尘器|वैक्यूम|sesalnik|sesalec/)
const ROBOT = kw(/robot|робот|ロボット|로봇|机器人|扫地|रोबोट/)
const STICK_VACUUM =
  kw(/dikey|stick|dyson|kablosuz|şarjlı|sarjli|vertical|akku|kabellos|escoba|inalámbric|inalambric|sin cable|balai|sans fil|scopa|senza fili|steelstofzuiger|snoerloos|pionow|bezprzewod|sem fio|вертикальн|беспроводн|スティック|コードレス|무선|스틱|无线|手持|कॉर्डलेस|pokoncn|palicn|akumulatorsk|brezzicn/)
const WATER_HEATER =
  kw(/şofben|sofben|termosifon|water heater|geyser|warmwasser|durchlauferhitzer|calentador|chauffe.?eau|ballon d'eau chaude|scaldabagno|scaldacqua|bojler|podgrzewacz|esquentador|termoacumulador|aquecedor de água|водонагреватель|бойлер|給湯器|温水器|온수기|热水器|गीज़र|गीजर|वॉटर हीटर|grelnik (za )?(sanitarn[ae] )?vod|sanitarna voda|topla voda/)
const HOT_TUB = kw(/jakuzi|jacuzzi|hot ?tub|\bspa\b|джакузи|ジャグジー|자쿠지|按摩浴缸|जकूज़ी|masazn[aei] (bazen|kad)/)
const FOUNTAIN = kw(/süs havuzu|sus havuzu|çeşme|cesme|fountain|fontan|fontaine(?! (a|à) eau)|fontein|fuente|springbrunnen|chafariz|фонтан|噴水|분수|喷泉|फव्वारा|vodomet/)
/** Christmas tree (its plug or its lights), in the languages of the locales; English needs "tree", so "Xmas string lights" stay string lights */
const XMAS_TREE =
  kw(/christmas[ _-]?tree|xmas[ _-]?tree|yılbaşı[ _]ağacı|yilbasi[ _]agaci|çam[ _]ağacı|weihnachtsbaum|tannenbaum|christbaum|árbol[ _]de[ _]navidad|arbol[ _]de[ _]navidad|sapin|arbre[ _]de[ _]noël|arbre[ _]de[ _]noel|albero[ _]di[ _]natale|kerstboom|choinka|árvore[ _]de[ _]natal|arvore[ _]de[ _]natal|arvore[ _]natal|árvore[ _]natal|pinheiro[ _]de[ _]natal|ёлк|новогодн.{0,3}[ _]ел|クリスマスツリー|크리스마스[ _]트리|圣诞树|聖誕樹|क्रिसमस[ _]ट्री|(bozicn|novoletn)[aeo] (drev|jelk|smrek)/)
const OUTDOOR_SHOWER =
  kw(/bahçe duş|bahce dus|dış duş|dis dus|outdoor shower|gartendusche|außendusche|aussendusche|ducha exterior|ducha de jard|douche extérieure|douche exterieure|douche de jardin|doccia esterna|doccia da giardino|buitendouche|tuindouche|prysznic ogrodowy|chuveiro exterior|уличный душ|летний душ|屋外シャワー|야외 샤워|户外淋浴|आउटडोर शावर|(zunanj|vrtn)[aei] (tus|prh)/)
const SPRINKLER =
  kw(/sulama|irrigation|fıskiye|fiskiye|sprinkler|bewässerung|bewaesserung|sprenger|riego|aspersor|arrosage|arroseur|irriga|beregening|sproeier|nawadnian|zraszacz|\brega\b|полив|散水|スプリンクラー|스프링클러|灌溉|洒水|सिंचाई|स्प्रिंकलर|namak(a|u)|zaliv(a|n)|razprsil|skropil/)
const GRILL = kw(/mangal|barbekü|barbeku|barbecue|barbacoa|parrilla|grill|griglia|churrasq|(?<!аэро)гриль|мангал|барбекю|バーベキュー|グリル|그릴|바베큐|烧烤|ग्रिल|\bzar\b|\brostilj|plinski zar/)
const EV_CHARGER =
  kw(/şarj istasyon|sarj istasyon|wallbox|ev charger|araç şarj|arac sarj|zappi|easee|ladestation|ladesäule|ladesaeule|punto de recarga|cargador de coche|borne de recharge|colonnina|ricarica auto|laadpaal|laadstation|stacja ładowania|ładowarka samochod|carregador de carro|зарядная станция|электрозарядн|充電スタンド|ev充電|전기차 충전|充电桩|चार्जिंग स्टेशन|polnilnic|polnilna postaj|polnil(ec|nik) (za )?(avto|vozil)/)
const BOILER = kw(/kombi|boiler|heizkessel|gastherme|\btherme\b|caldera|chaudière|chaudiere|caldaia|cv-ketel|cv ketel|kocioł|kociol|caldeira|котёл|котел|ボイラー|보일러|锅炉|壁挂炉|बॉयलर|\bkotel|\bkotl[aeiou]\b|kotlovnic|\bpec\b|centralna kurjava|centralno (gretje|ogrevanje)|kurilnic/)
const RADIATOR = kw(/radyatör|petek|radiator|heizkörper|heizkoerper|radiador|radiateur|radiatore|grzejnik|kaloryfer|радиатор|ラジエーター|라디에이터|暖气片|रेडिएटर/)
const THERMOSTAT = kw(/termostat|thermostat|термостат|サーモスタット|온도조절기|温控器|恒温器|थर्मोस्टेट/)
const TOWEL_WARMER =
  kw(/havlupan|towel|handtuch|toallero|sèche-serviette|seche-serviette|sèche serviette|scaldasalviette|handdoek|suszarka na ręczniki|toalheiro|полотенцесушител|タオル|수건|毛巾|तौलिया|brisac|kopalniski radiator/)
const COFFEE = kw(/kahve|coffee|espresso|kaffee|caff?[eéè]|koffie|kawa\b|ekspres|кофе|コーヒー|커피|咖啡|कॉफ़ी|कॉफी|kav(a|n[ai]|ar|omat)\b|kavn[ai]/)
const KETTLE = kw(/kettle|su ısıtıcı|su isitici|wasserkocher|hervidor|bouilloire|bollitore|waterkoker|czajnik|chaleira|чайник|ケトル|전기포트|주전자|水壶|केतली|kuhalnik (za )?vod|\bcajnik/)
const MICROWAVE = kw(/mikrodalga|microwave|mikrowelle|micro[- ]?ond|magnetron|mikrofal|микроволнов|電子レンジ|전자레인지|微波炉|माइक्रोवेव|mikrovaln|mikrovalov/)
const AIR_FRYER =
  kw(/air ?fryer|аэрогрил|fritöz|fritoz|fritteuse|freidora|friteuse|friggitrice|frituurpan|frytkownica|fritadeira|фритюрниц|аэрофритюр|ノンフライヤー|에어프라이어|空气炸锅|एयर फ्रायर|fritez|cvrtnik/)
const BLENDER = kw(/blender|smoothie|licuadora|liquidificador|frullatore|mixeur|standmixer|блендер|ブレンダー|블렌더|믹서기|搅拌机|破壁机|料理机|ब्लेंडर|mesalnik|smuti/)
const ROUTER = kw(/router|routeur|modem|роутер|маршрутизатор|ルーター|공유기|路由器|राउटर|usmerjevalnik/)
const PRINTER = kw(/yazıcı|yazici|printer|drucker|impres|imprimante|stampante|drukarka|принтер|プリンター|프린터|打印机|प्रिंटर|tiskalnik/)
const PET_FEEDER = kw(/mama|feeder|futterautomat|futterspender|comedero|comedouro|croquette|distributore di cibo|voerautomaat|karmnik|кормушк|кормилк|給餌|급식기|喂食器|फीडर|krmilnic|avtomat za hran|hranilnik za (mack|ps|ziv)/)
const DEHUMIDIFIER = kw(/nem alma|dehumid|deshumid|déshumid|deumid|desumid|entfeuchter|ontvochtiger|osuszacz|осушител|除湿|제습|डीह्यूमिडिफ़ायर|razvlazil/)
const HUMIDIFIER = kw(/nemlendirici|humidifier|humidif|umidif|befeuchter|bevochtiger|nawilżacz|nawilzacz|увлажнител|加湿|가습기|ह्यूमिडिफ़ायर|vlazil(ec|nik)/)
const PURIFIER = kw(/hava temizle|purifier|purifica|luftreiniger|luchtreiniger|oczyszczacz|очистител|空気清浄|공기청정|空气净化|प्यूरीफायर|cistil(ec|nik) zraka/)
const SPACE_HEATER =
  kw(/ısıtıcı|isitici|konvektör|konvektor|convector|heizlüfter|heizluefter|heizgerät|calefactor|stufa|termoventilatore|kachel|farelka|termowentylator|aquecedor|обогревател|난로|取暖器|暖风机|kalorifer|\bgrelec|\bgrelnik|elektricni radiator/)
const HEATER = kw(/heater|ヒーター|히터|हीटर/)
const SIREN = kw(/siren|сирена|サイレン|사이렌|警报器|सायरन/)
const WASHER = kw(/çamaşır|camasir|washer|washing|waschmaschine|lavadora|lave-linge|lave linge|machine a laver|lavatrice|\bwasmachine|pralka|maquina de lavar(?! lou)|lavar roupa|стиральн|洗濯機|세탁기|洗衣机|वॉशिंग मशीन|pralni (stroj|avtomat)/)
const DRYER = kw(/kurutma|dryer|trockner|secadora|sèche-linge|seche-linge|sèche linge|asciugatrice|droger|droogtrommel|suszarka|secador|сушильн|乾燥機|건조기|烘干机|ड्रायर|susiln/)
const DISHWASHER =
  kw(/bulaşık|bulasik|dishwasher|geschirrspüler|geschirrspueler|spülmaschine|spuelmaschine|lavavajillas|lavaplatos|lave-vaisselle|lave vaisselle|laver la vaisselle|lavastoviglie|vaatwas|zmywark|lava-louça|lava-loiça|máquina de lavar louça|посудомо|食洗機|食器洗|식기세척기|洗碗机|डिशवॉशर|pomivaln/)
const OVEN = kw(/fırın|firin|oven|backofen|horno|forno|piekarnik|духовк|オーブン|오븐|烤箱|ओवन|pecic/)
/** Numbered outlets (Outlet 1, socket_2): outlets of a smart power strip */
const OUTLET = kw(/(?:priz|outlet|socket|soket|steckdose|enchufe|prise|presa|stopcontact|gniazd[a-z]*|tomada|розетк[а-я]*|vticnic[aei]?|vtic|コンセント|콘센트|插座|插孔|सॉकेट)[ _-]?\d\b/)
const WATER_DISPENSER =
  kw(/sebil|water dispenser|su makinesi|su pınarı|wasserspender|dispensador de agua|distributeur d'eau|distributore d'acqua|erogatore|waterdispenser|waterkoeler|dystrybutor wody|bebedouro|кулер|ウォーターサーバー|정수기|饮水机|(वाटर|वॉटर) डिस्पेंसर|fontaine (a|à) eau|avtomat za vod|tocilnik (za )?vod|pitnik/)
const AC = kw(/klima|air ?con|airco|acondicionado|condicionado|climatiz|climatis|condizionatore|кондиционер|エアコン|에어컨|空调|एयर कंडीशनर|klimatsk/)
const WALL_SWITCH =
  kw(/duvar anahtar|wall switch|lichtschalter|wandschalter|interruptor de pared|interruptor de parede|interrupteur mural|interruttore a muro|wandschakelaar|lichtschakelaar|włącznik światła|wlacznik swiatla|выключатель|壁スイッチ|벽 스위치|墙壁开关|दीवार स्विच|stensk[aoi] stikal|\bstikal/)
const VALVE = kw(/\btrv\b|vana|valve|ventil\b|v[aá]lvula|valvol|vanne|zaw[oó]r|głowica|glowica|клапан|вентиль|バルブ|밸브|阀|वाल्व|termostatsk[aei] glav|\bglavic/)
const WATER = kw(/\bsu(yu)?\b|water|wasser|agua|água|\beau\b|acqua|woda|wody|вод|水|물|पानी|\bvod[aeo]\b|\bvodn/)
const MAIN = kw(/ana vana|main|haupt|principal|hoofd|główny|glowny|главн|元栓|메인|总阀|मुख्य|glavn/)
const MOTORCYCLE = kw(/motosiklet|motor(?!ola)|scooter|vespa|\bmoto\b|motocic|motocykl|roller|skuter|мотоцикл|скутер|байк|バイク|オートバイ|오토바이|스쿠터|摩托|मोटरसाइकिल|स्कूटर/)
const SCOOTER = kw(/scooter|vespa|roller|skuter|скутер|スクーター|스쿠터|踏板|स्कूटर/)
const CAR =
  kw(/araba|araç|arac|\bcar\b|\bauto\b|coche|carro|voiture|samoch[oó]d|машина|автомобил|クルマ|自動車|자동차|汽车|爱车|गाड़ी|tesla|bmw|audi|mercedes|toyota|renault|fiat|volkswagen|\bvw\b|togg|hyundai|\bkia\b|ford|peugeot|skoda|honda|volvo|polestar|byd|\bavto(mobil)?\b|\bvozil[oa]\b/)
export const DOORBELL = kw(/kapı zili|kapi zili|doorbell|\bzil\b|türklingel|klingel|timbre|sonnette|campanello|deurbel|dzwonek|campainha|звонок|ドアホン|インターホン|呼び鈴|초인종|도어벨|门铃|डोरबेल|\bzvonec|hisni zvonec/)
const GATE =
  kw(/bahçe kapı|bahce kapi|\bgate\b|kapı motoru|kapi motoru|\btor\b|gartentor|einfahrtstor|hoftor|port[oó]n|cancela|portail|cancello|\bpoort\b|brama|portão|portao|ворота|ゲート|門扉|대문|게이트|大门|गेट|फाटक|dvoriscn[aei] vrata|vrata (na )?dvorisc|vrtna vrata/)
const AWNING = kw(/tente|awning|p[eé]rgol|пергол|パーゴラ|퍼걸러|markise|markies|markiz|toldo|banne|tenda da sole|zonnescherm|маркиз|オーニング|어닝|遮阳篷|शामियाना|\btend[aei]\b/)
const WINDOW = kw(/pencere|window|fenster|ventana|fenêtre|fenetre|finestra|\braam\b|okno|janela|окно|窓|창문|窗|खिड़की|\bokn[oaiu]\b|\bokensk/)
const MAILBOX = kw(/posta|mailbox|mail|briefkasten|buz[oó]n|boîte aux lettres|boite aux lettres|brievenbus|skrzynka|correio|correo|почтов|郵便|ポスト|우편함|信箱|邮箱|डाक|nabiralnik/)
const SOLAR =
  kw(/güneş|gunes|solar|\bpv\b|inverter|invertör|invertor|photovolta|fotovolta|fotowolta|solaire|zonne|słoneczn|sloneczn|wechselrichter|omvormer|солнечн|инвертор|太陽光|ソーラー|パワコン|태양광|인버터|光伏|太阳能|逆变器|सौर|सोलर|इन्वर्टर|soncn|fotonapet|fotovolt|razsmernik|elektrarn/)

/** Rooms for technology and laundry, by name: they have no type of their own */
const TECH_ROOM = kw(/kazan daire|teknik oda|utility|boiler room|plant room|technik|heizungs|heizraum|hauswirtschaft|\bhwr\b|cuarto tecnico|sala de maquinas|buanderie|local technique|chaufferie|locale (tecnico|caldaia)|technische ruimte|cv ruimte|bijkeuken|kotlownia|pomieszczenie techniczne|area tecnica|casa das maquinas|kotlovnic|kurilnic|tehnicn[aei] (prostor|soba)|strojnic|\bklet\b|basement|keller|kelder|cellar|cantina|sotano|piwnica|cave\b|bodrum|котельная|подвал|機械室|地下|지하|보일러실|设备间/)
const LAUNDRY = kw(/camasir oda|laundry|waschkuche|waschkueche|lavadero|buanderie|lavanderia|wasruimte|washok|pralnia|area de servico|pralnic|susilnic|постирочная|洗濯室|세탁실|洗衣房|लॉन्ड्री/)

const KIDS = kw(/cocuk oda|bebek oda|\bkids?\b|child|nursery|kinderzimmer|babyzimmer|nin[oa]s|infantil|enfant|cameretta|bambin|kinderkamer|dzieci|crianca|quarto do bebe|otrosk|детск|子供|아이|儿童|बच्च/)

/** The paved ground before a house or a garage (an American front yard or back yard is a garden) */
const YARD = kw(/dvorisc|\bdovoz|\bavlu\b|driveway|courtyard|^(yard\W*)+$|einfahrt|auffahrt|\bhof\b|\bcour\b|cortile|vialetto|\boprit\b|podjazd|podworz|dziedzin|entrada de (carros|coches|veiculos)|\bдвор|подъезд|車道|진입로|车道|ड्राइववे/)

const ROOM_TESTS: [RoomType, RegExp][] = [
  // Outdoor spaces and garage, from the name; areas like "Garden lights" count as the garden too
  ['garage', any(GARAGE, PARKING)],
  ['balcony', BALCONY],
  ['terrace', TERRACE],
  ['garden', any(GARDEN, YARD, /\boutside\b|\boutdoors?\b|draussen|aussenbereich|\bexterior\b|\bbuiten\b|\besterno\b|na zewnatrz|\bzunaj\b|\bokolica\b|улица|屋外|야외|室外/)],
  ['living', any(ROOM_WORDS.living, /sofa/)],
  ['kitchen', any(ROOM_WORDS.kitchen, /stove/)],
  ['bedroom', any(ROOM_WORDS.bedroom, KIDS)],
  ['bathroom', any(ROOM_WORDS.bathroom, /shower/)],
  ['entrance', any(ROOM_WORDS.entrance, /door/)],
  ['office', any(ROOM_WORDS.office, /laptop|desk/)],
]

/** Kind of a room from its name ('other' when the name says nothing) */
export function roomTypeOf(name: string): RoomType {
  const s = nameText(name)
  return ROOM_TESTS.find(([, re]) => re.test(s))?.[0] ?? 'other'
}

export type RoomUse = RoomType | 'dining' | 'kids' | 'laundry' | 'storage' | 'gym' | 'tech' | 'wc'
/** What a room is used for, finer than its type: its icon in the interface (ui/roomIcons.ts) */
export function roomUseOf(name: string): RoomUse {
  const s = nameText(name)
  if (isWc(name)) return 'wc'
  const use = ([['dining', DINING], ['kids', KIDS], ['laundry', LAUNDRY], ['gym', GYM], ['tech', TECH_ROOM], ['storage', STORAGE]] as [RoomUse, RegExp][]).find(([, re]) => re.test(s))
  return use?.[0] ?? roomTypeOf(name)
}

/** A room with a toilet and no bath */
const isWc = (name: string) => /\bwc\b|toilet|tuvalet|gastebad|aseo|toilettes|\bbagno di servizio|toaleta|lavabo|stranisc|туалет|санузел|トイレ|화장실|洗手间|शौचालय/.test(nameText(name)) && !/bath|banyo|\bbad\b|badezimmer|bano|salle de bain|badkamer|lazienk|banheiro|kopalnic|ванная/.test(nameText(name))

const roomType = (area: HaArea) => roomTypeOf(`${area.name} ${area.area_id} ${area.icon ?? ''}`)

const SIZE: Record<RoomType, [number, number]> = {
  living: [6.4, 5.2],
  kitchen: [4.4, 4.2],
  bedroom: [4.6, 4.2],
  bathroom: [2.8, 2.6],
  entrance: [3, 2.6],
  office: [3.6, 3.4],
  other: [3.6, 3.4],
  garage: [3.6, 6],
  garden: [8, 6],
  balcony: [3.6, 1.6],
  terrace: [5, 4],
}
const FLOOR: Record<RoomType, FloorMaterial> = {
  living: 'wood',
  kitchen: 'tile',
  bedroom: 'carpet',
  bathroom: 'tile',
  entrance: 'concrete',
  office: 'wood',
  other: 'wood',
  garage: 'concrete',
  garden: 'grass',
  balcony: 'deck',
  terrace: 'paving',
}
const ORDER: RoomType[] = ['living', 'kitchen', 'office', 'other', 'bedroom', 'bathroom', 'entrance', 'garage', 'balcony', 'terrace', 'garden']
/** Floor of an indoor room from its name, also for a "Garden room" */
export function indoorFloor(name: string): FloorMaterial {
  const s = nameText(name)
  return FLOOR[ROOM_TESTS.find(([type, re]) => !ROOM_KIND[type] && re.test(s))?.[0] ?? 'other']
}
/** Room type of the plan (model/types.ts > RoomType): outdoor spaces and garage */
const ROOM_KIND: Partial<Record<RoomType, NonNullable<Room['type']>>> = { garage: 'garage', garden: 'garden', balcony: 'balcony', terrace: 'terrace' }

export { uid }

/* ---------- placement helpers ---------- */

const ROT: Record<Side, number> = { back: 0, front: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }

/** Position at u (0-1) along the wall, with the item's back against the wall. */
function onWall(room: Room, side: Side, u: number, kind: ItemKind) {
  const depth = CATALOG[kind].size[1]
  // Doors and windows relative to the room boundary; everything else against the wall's inner face (the wall is centered
  // on the boundary, the inner face is WALL_IN inside).
  const inset = isAperture(kind) ? APERTURE_INSET : WALL_IN + depth / 2 + 0.02
  switch (side) {
    case 'back':
      return { x: room.x + u * room.w, z: room.z + inset, rot: ROT.back }
    case 'front':
      return { x: room.x + u * room.w, z: room.z + room.d - inset, rot: ROT.front }
    case 'left':
      return { x: room.x + inset, z: room.z + u * room.d, rot: ROT.left }
    case 'right':
      return { x: room.x + room.w - inset, z: room.z + u * room.d, rot: ROT.right }
  }
}

/** The same for a wall as geometry.ts > wallRuns gives it, at a (m) along it: a room of several parts has walls on all of them */
function atRun(run: WallRun, a: number, kind: ItemKind) {
  const inset = isAperture(kind) ? APERTURE_INSET : WALL_IN + CATALOG[kind].size[1] / 2 + 0.02
  const face = run.line + (run.side === 'back' || run.side === 'left' ? inset : -inset)
  return run.horizontal ? { x: a, z: face, rot: ROT[run.side] } : { x: face, z: a, rot: ROT[run.side] }
}

/** Places along the walls of a room on these sides, from one corner to the other: only where there is a wall and no stairs before it */
function alongWalls(room: Room, rooms: Room[], items: Item[], kind: ItemKind, sides: Side[], step: number) {
  const stairs = items.filter((i) => i.kind === 'stairs').flatMap((i) => footprints(i))
  const out: { x: number; z: number; rot: number }[] = []
  for (const side of sides)
    for (const run of wallRuns(room, rooms)) {
      if (run.side !== side || run.half) continue
      for (let a = run.a0 + 0.4; a <= run.a1 - 0.4 + 1e-6; a += step) {
        const p = atRun(run, a, kind)
        const [fx, fz] = [p.x + Math.sin(p.rot) * 0.3, p.z + Math.cos(p.rot) * 0.3]
        if (!stairs.some((b) => fx > b.minX && fx < b.maxX && fz > b.minZ && fz < b.maxZ)) out.push(p)
      }
    }
  return out
}

function at(room: Rect, u: number, v: number, rot = 0) {
  return { x: room.x + u * room.w, z: room.z + v * room.d, rot }
}

const radius = (k: ItemKind) => Math.max(...CATALOG[k].size) / 2

function free(items: Item[], x: number, z: number, kind: ItemKind, rot = 0) {
  return items.every((it) => Math.hypot(it.x - x, it.z - z) > (radius(it.kind) + radius(kind)) * 0.8) && !blocksDoor(items, { kind, x, z, rot })
}

/** Free place for a wall item of an outdoor room: on the walls of the house, every half meter */
function houseSlot(room: Room, rooms: Room[], items: Item[], kind: ItemKind) {
  const level = { id: 'gen', name: '', rooms, items }
  // Clear of the corners when the wall is long enough for that; an awning in the middle of the wall
  for (const m of [Math.max(0.5, CATALOG[kind].size[0] / 2 + 0.1), 0.5])
    for (const run of wallRuns(room, rooms, 'house')) {
      const places: number[] = []
      for (let a = run.a0 + m; a <= run.a1 - m + 1e-6; a += 0.25) places.push(a)
      const mid = (run.a0 + run.a1) / 2
      if (kind === 'awning') places.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))
      for (const a of places) {
        const p = atRun(run, a, kind)
        // Nothing stands where the car drives in
        if (!isWallMounted(kind) && items.some((i) => i.kind === 'garageDoor' && Math.hypot(i.x - p.x, i.z - p.z) < garageDoorWidth(i) / 2 + CATALOG[kind].size[0] / 2 + 0.7)) continue
        if (checkItem(level, { kind, ...p }).ok) return p
      }
    }
  return null
}

/** Free place for a doorbell: outside, on the wall beside the front door */
function besideFrontDoor(door: Item, { rooms, items }: { rooms: Room[]; items: Item[] }) {
  const way = frontDoor([door], rooms)
  if (!way) return null
  const level = { id: 'gen', name: '', rooms, items }
  const rot = (way.side > 0 ? door.rot + Math.PI : door.rot) % (2 * Math.PI)
  const at = besideDoor(door, -way.side, WALL_IN + CATALOG.doorbell.size[1] / 2 + 0.01)
  for (const gap of [0.25, 0.5, 0.75, 1])
    for (const side of [1, -1]) {
      const a = side * (doorWidth(door) / 2 + gap)
      const p = { x: at.x + Math.cos(rot) * a, z: at.z - Math.sin(rot) * a, rot }
      if (checkItem(level, { kind: 'doorbell', ...p }).ok) return p
    }
  return null
}

/** Kinds that do not fit just anywhere: wider or deeper than a meter */
const LARGE = (kind: ItemKind) => Math.max(...CATALOG[kind].size) > 1 && kind !== 'door' && kind !== 'window'

/** The first place in a room where an item may stand (or hang) by the placement rules, near the walls first */
function freeSpot(room: Room, rooms: Room[], items: Item[], it: Item) {
  const level = { id: 'gen', name: '', rooms, items }
  if (CATALOG[it.kind].wall) {
    // Along the walls, every quarter meter
    const sides = WALL_PREF[it.kind] ?? (['back', 'left', 'right', 'front'] as Side[])
    if (room.parts) return alongWalls(room, rooms, items, it.kind, sides, 0.25).find((p) => checkItem(level, { ...it, ...p }).ok) ?? null
    for (const side of sides)
      for (let a = 0.25, len = side === 'back' || side === 'front' ? room.w : room.d; a < len; a += 0.25) {
        const p = onWall(room, side, a / len, it.kind)
        if (checkItem(level, { ...it, ...p }).ok) return p
      }
    return null
  }
  const spots: { x: number; z: number; rot: number; d: number }[] = []
  for (let x = room.x + 0.4; x < room.x + room.w - 0.3; x += 0.2)
    for (let z = room.z + 0.4; z < room.z + room.d - 0.3; z += 0.2) {
      const walls: [number, number][] = [
        [z - room.z, ROT.back],
        [x - room.x, ROT.left],
        [room.x + room.w - x, ROT.right],
        [room.z + room.d - z, ROT.front],
      ]
      const [d, rot] = walls.reduce((a, b) => (b[0] < a[0] - 1e-6 ? b : a))
      spots.push({ x, z, rot, d })
    }
  const turns = LARGE(it.kind) ? [0, Math.PI / 2, -Math.PI / 2, Math.PI] : [0]
  spots.sort((a, b) => a.d - b.d)
  for (const turn of turns) {
    const s = spots.find((s) => checkItem(level, { ...it, x: s.x, z: s.z, rot: s.rot + turn }).ok)
    if (s) return { x: s.x, z: s.z, rot: s.rot + turn }
  }
  return null
}

/** The room for a device without an area (HOME_OF); undefined when the plan has none for it */
function homeOf(kind: ItemKind, rooms: Room[], types: Map<string, RoomType>) {
  const want = HOME_OF.find(([kinds]) => kinds.includes(kind))?.[1] ?? []
  for (const w of want) {
    const room = rooms.find((r) => (typeof w === 'string' ? types.get(r.id) === w : w.test(nameText(r.name))))
    if (room) return room
  }
  return undefined
}

/** Finds a free spot for a wall item: the preferred walls in order, every 0.7 m. */
function wallSlot(room: Room, rooms: Room[], items: Item[], kind: ItemKind, sides: Side[]) {
  if (room.parts && !isOutdoor(room)) {
    const all = alongWalls(room, rooms, items, kind, sides, 0.5)
    const p = all.find((p) => checkItem({ id: 'gen', name: '', rooms, items }, { kind, ...p }).ok) ?? all[0]
    if (p) return p
  }
  for (const side of sides) {
    const len = side === 'back' || side === 'front' ? room.w : room.d
    const n = Math.max(1, Math.floor((len - 0.8) / 0.7))
    for (let i = 0; i <= n; i++) {
      const u = (0.4 + (i * (len - 0.8)) / n) / len
      const p = onWall(room, side, u, kind)
      if (free(items, p.x, p.z, kind, p.rot)) return p
    }
  }
  return onWall(room, sides[0], 0.5, kind)
}

/** Free spot near the corners for a floor item. */
function floorSlot(room: Room, items: Item[], kind: ItemKind) {
  const m = 0.5
  const pts = [
    [room.x + room.w - m, room.z + m],
    [room.x + m, room.z + m],
    [room.x + room.w - m, room.z + room.d - m],
    [room.x + m, room.z + room.d - m],
    [room.x + room.w / 2, room.z + room.d - m],
    [room.x + room.w - m, room.z + room.d / 2],
  ]
  for (const [x, z] of pts) if (free(items, x, z, kind)) return { x, z, rot: 0 }
  return { x: room.x + room.w / 2, z: room.z + room.d / 2, rot: 0 }
}

/* ---------- room templates (unbound items; entities are bound to them later) ---------- */

/**
 * The room the template is built in and all rooms of its floor: used when shifting an item that blocks a door. In a house
 * of planHouse: whether it is the hall, a living room beside the hall, and what only keeps a place free.
 */
let ctx: { room: Room; rooms: Room[]; house?: boolean; hall?: boolean; aside?: boolean; ground?: boolean; keep?: Set<string> } | null = null
const SHIFTS = [0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5]

/**
 * Adds a template item. Doors are placed before furniture; an item in front of a door, or where an earlier one had to move
 * to, is shifted along its own axis (along the wall for wall items), and skipped when there is no room.
 */
function add(items: Item[], kind: ItemKind, p: { x: number; z: number; rot: number }, y?: number, len?: number) {
  const it: Item = { id: uid('it'), kind, x: p.x, z: p.z, rot: p.rot, y, ...(len ? { len } : {}) }
  const level = ctx && { id: 'gen', name: '', rooms: ctx.rooms, items }
  if (!blocksDoor(items, it) && (!level || checkItem(level, it).ok)) {
    items.push(it)
    return it
  }
  if (ctx && level) {
    for (const d of SHIFTS) {
      const cand = { ...it, x: p.x + d * Math.cos(p.rot), z: p.z - d * Math.sin(p.rot) }
      if (!inRoom(ctx.room, cand.x, cand.z) || blocksDoor(items, cand)) continue
      if (checkItem(level, cand).ok) {
        items.push(cand)
        return cand
      }
    }
  }
  return it
}

/** Lines items up side by side along a wall. */
function rowAlong(room: Room, items: Item[], side: Side, kinds: ItemKind[], start = 0.15, lens: Partial<Record<ItemKind, number>> = {}) {
  const len = side === 'back' || side === 'front' ? room.w : room.d
  let cursor = start
  for (const k of kinds) {
    const w = lens[k] ?? CATALOG[k].size[0]
    if (cursor + w > len - 0.1 + 1e-6) break
    add(items, k, onWall(room, side, (cursor + w / 2) / len, k), undefined, lens[k])
    cursor += w + 0.02
  }
}

/** Stretches along a wall where a kitchen can stand, from and to in the row's own direction: left to right as seen from its front (m) */
function freeAlong(room: Room, items: Item[], side: Side): { a: number; b: number }[] {
  const len = side === 'back' || side === 'front' ? room.w : room.d
  const level = { id: 'gen', name: '', rooms: ctx?.rooms ?? [room], items }
  const out: { a: number; b: number }[] = []
  for (let t = WALL_IN + 0.06; t <= len - WALL_IN - 0.06 + 1e-6; t += 0.05) {
    const cand = { id: '', kind: 'kitchenCounter' as const, entityId: null, ...rowAt(room, side, t, 'kitchenCounter'), len: 0.1 }
    if (!checkItem(level, cand).ok || blocksDoor(items, cand)) continue
    const last = out.at(-1)
    if (last && t - 0.05 <= last.b + 1e-6) last.b = t + 0.05
    else out.push({ a: t - 0.05, b: t + 0.05 })
  }
  return out
}
/** A place against a wall, t m from its left end as seen from the front */
const rowAt = (room: Room, side: Side, t: number, kind: ItemKind) => {
  const len = side === 'back' || side === 'front' ? room.w : room.d
  return onWall(room, side, (side === 'back' || side === 'right' ? t : len - t) / len, kind)
}

/**
 * A fitted kitchen along the back wall, or along the one with most room for it: fridge, worktop with the sink, dishwasher, cooker with
 * its hood, worktop again. What HA may know is an item of its own (fridge, dishwasher, cooker, hood), everything else is the counter's
 * (model/kitchen.ts). Short walls get less of it, long ones a tall cabinet too.
 */
function layKitchen(room: Room, items: Item[]) {
  const walls = (['back', 'left', 'right', 'front'] as Side[]).flatMap((side) => freeAlong(room, items, side).map((s) => ({ side, ...s, len: s.b - s.a })))
  const at = walls.find((s) => s.side === 'back' && s.len >= 2.6) ?? walls.sort((p, q) => q.len - p.len)[0]
  if (!at || at.len < 1.2) return
  const wide = (k: ItemKind) => CATALOG[k].size[0]
  // In a big kitchen the row ends before it gets too long
  const all = Math.floor(Math.min(at.len, 5) * 20 + 1e-6) / 20
  let left = all
  const take = (k: ItemKind, from: number) => (all >= from ? ((left -= wide(k)), true) : false)
  const [cooker, fridge, dish, tall] = [take('stove', 1.5), take('fridge', 2), take('dishwasher', 3.2), take('tallCabinet', 4.8)]
  const round = (v: number) => Math.round(v * 100) / 100
  // The sink stands beside the dishwasher; on both sides of the cooker there is worktop where there is room for it
  const sink = round(dish ? Math.min(1.8, Math.max(0.6, left - 0.6)) : left)
  const rest = round(left - sink)
  const before = rest >= 1.1 ? round(rest - 0.5) : 0
  const counter = (len: number, base: string[], wall?: string[]): [ItemKind, number, Partial<Item>] => ['kitchenCounter', len, { len, kitchen: { base: fitUnits(base, len, base.includes('sink')), ...(wall ? { wall } : {}) } }]
  const row: [ItemKind, number, Partial<Item>][] = [
    ...(tall ? [['tallCabinet', wide('tallCabinet'), {}] as [ItemKind, number, Partial<Item>]] : []),
    ...(fridge ? [['fridge', wide('fridge'), {}] as [ItemKind, number, Partial<Item>]] : []),
    counter(sink, sink >= 1.5 ? ['drawers', 'doors', 'sink'] : sink >= 0.95 ? ['drawers', 'sink'] : ['sink']),
    ...(dish ? [['dishwasher', wide('dishwasher'), { variant: 'built' }] as [ItemKind, number, Partial<Item>]] : []),
    ...(before ? [counter(before, ['drawers'])] : []),
    ...(cooker ? [['stove', wide('stove'), {}] as [ItemKind, number, Partial<Item>]] : []),
    ...(rest - before >= 0.3 ? [counter(round(rest - before), [rest - before < 0.4 ? 'rack' : 'drawers'])] : []),
  ]
  let t = at.a + 0.01
  for (const [kind, w, more] of row) {
    const spot = rowAt(room, at.side, t + w / 2, kind)
    place(items, kind, spot, more)
    // The wall above goes on: a cabinet over the dishwasher, the hood over the cooker
    if (kind === 'dishwasher') place(items, 'wallCabinet', rowAt(room, at.side, t + w / 2, 'wallCabinet'), { len: w, kitchen: { wall: ['door'] } })
    if (kind === 'stove') place(items, 'cookerHood', rowAt(room, at.side, t + w / 2, 'cookerHood'))
    t += w
  }
}

function template(type: RoomType, room: Room, items: Item[]) {
  ctx ??= { room, rooms: [room] }
  switch (type) {
    case 'living': {
      if (ctx.aside) {
        livingAside(room, items)
        break
      }
      add(items, 'rug', at(room, 0.5, 0.55))
      // TV unit against the wall, TV standing on it; the unit is 2.2 m so a console fits next to the TV
      const unit = add(items, 'tvUnit', onWall(room, 'back', 0.5, 'tvUnit'))
      if (unit) unit.len = 2.2
      const tvAt = onWall(room, 'back', 0.5, 'tv')
      const tv = add(items, 'tv', unit ? { ...tvAt, x: unit.x } : tvAt, unit ? 0.5 : undefined)
      if (tv) tv.variant = unit ? 'stand' : 'wall'
      add(items, 'sofa', at(room, 0.5, 0.76, Math.PI))
      add(items, 'coffeeTable', at(room, 0.5, 0.5))
      add(items, 'armchair', at(room, 0.17, 0.48, Math.PI / 2))
      add(items, 'bookshelf', onWall(room, 'left', 0.2, 'bookshelf'))
      add(items, 'plant', at(room, 0.92, 0.12))
      break
    }
    case 'kitchen': {
      layKitchen(room, items)
      // With a dining room next to it an island: its cabinets face the worktop, the stools stand behind
      if (ctx.house && room.w >= 3.6 && room.d >= 3.9 && ctx.rooms.some((r) => DINING.test(nameText(r.name)))) {
        // As long as the doorways on both sides leave room
        let island: Item | null = null
        for (const len of [2.4, 2.1, 1.8, 1.5]) for (const dx of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3]) island ??= place(items, 'kitchenIsland', { x: room.x + room.w / 2 + dx, z: room.z + 2.35, rot: Math.PI }, { len, kitchen: { base: fitUnits(['drawers', 'doors', 'drawers'], len) } })
        if (island) for (let k = 0, n = Math.floor(island.len! / 0.7); k < n; k++) place(items, 'barStool', { x: island.x + (k - (n - 1) / 2) * 0.65, z: island.z + 0.6, rot: Math.PI })
        break
      }
      add(items, 'diningTable', at(room, 0.5, 0.66))
      add(items, 'chair', at(room, 0.5, 0.86, Math.PI))
      add(items, 'chair', at(room, 0.5, 0.46, 0))
      break
    }
    case 'bedroom': {
      const bed = add(items, 'bed', { x: room.x + room.w / 2, z: room.z + WALL_IN + 1.05 + 0.02, rot: 0 })
      add(items, 'nightstand', { x: bed.x - 1.15, z: room.z + WALL_IN + 0.25, rot: 0 })
      add(items, 'nightstand', { x: bed.x + 1.15, z: room.z + WALL_IN + 0.25, rot: 0 })
      add(items, 'wardrobe', onWall(room, 'left', 0.62, 'wardrobe'))
      add(items, 'plant', at(room, 0.9, 0.86))
      break
    }
    case 'bathroom': {
      rowAlong(room, items, 'back', isWc(room.name) ? ['toilet'] : ['bathtub', 'toilet'], isWc(room.name) ? (room.w - CATALOG.toilet.size[0]) / 2 : 0.12)
      const basin = add(items, 'washbasin', onWall(room, 'right', 0.62, 'washbasin'))
      add(items, 'mirrorLight', { x: room.x + room.w - WALL_IN - 0.04, z: basin.z, rot: -Math.PI / 2 })
      break
    }
    case 'entrance': {
      if (ctx.hall) furnishHall(room, items)
      else add(items, 'shoeCabinet', onWall(room, 'left', 0.45, 'shoeCabinet'))
      break
    }
    case 'office': {
      const desk = add(items, 'desk', onWall(room, 'back', 0.5, 'desk'))
      add(items, 'chair', { x: desk.x, z: desk.z + 0.75, rot: Math.PI })
      add(items, 'monitor', { x: desk.x - 0.15, z: desk.z - 0.1, rot: 0 }, 0.75)
      add(items, 'deskLamp', { x: desk.x + 0.52, z: desk.z - 0.05, rot: 0 }, 0.75)
      add(items, 'bookshelf', onWall(room, 'right', 0.5, 'bookshelf'))
      add(items, 'plant', at(room, 0.12, 0.88))
      break
    }
    case 'garage': {
      if (outerRuns(room, ctx.rooms).some((r) => r.side === 'front' && r.a1 - r.a0 > 3)) place(items, 'garageDoor', onWall(room, 'front', 0.5, 'garageDoor'))
      // Along one wall, in the long garage of a house the one across from its door: the rest is for the car
      const wall = ctx.house ? 'back' : 'left'
      place(items, 'storageRack', onWall(room, wall, ctx.house ? 2.36 / room.w : 0.18, 'storageRack'))
      place(items, 'workbench', onWall(room, wall, ctx.house ? 0.92 / room.w : 0.46, 'workbench'))
      place(items, 'toolWall', onWall(room, wall, ctx.house ? 0.92 / room.w : 0.46, 'toolWall'))
      break
    }
    case 'terrace': {
      place(items, 'outdoorTable', at(room, 0.32, 0.5))
      place(items, 'lounger', at(room, 0.7, 0.5))
      place(items, 'lounger', at(room, 0.88, 0.5))
      place(items, 'planter', { x: room.x + 0.8, z: room.z + room.d - 0.45, rot: 0 }, { len: 1 })
      place(items, 'planter', { x: room.x + room.w - 0.8, z: room.z + room.d - 0.45, rot: 0 }, { len: 1 })
      break
    }
    case 'balcony': {
      place(items, 'armchair', at(room, 0.2, 0.5, Math.PI / 2))
      place(items, 'roundTable', at(room, 0.44, 0.45))
      place(items, 'planter', { x: room.x + room.w - 0.75, z: room.z + room.d - 0.42, rot: 0 }, { len: 1.2 })
      break
    }
    case 'garden': {
      if (ctx.house) {
        houseGarden(room, items)
        break
      }
      place(items, 'tree', { x: room.x + 1.4, z: room.z + room.d - 1.4, rot: 0 }, { len: 3.6 })
      place(items, 'tree', { x: room.x + room.w - 1.3, z: room.z + 1.4, rot: 0 }, { len: 4.4, variant: 'olive' })
      place(items, 'bush', { x: room.x + room.w / 2, z: room.z + room.d - 0.5, rot: 0 }, { len: Math.min(4, room.w - 4.5), variant: 'hedge' })
      place(items, 'flowerBed', { x: room.x + 1.4, z: room.z + 0.45, rot: 0 }, { len: 2 })
      place(items, 'outdoorTable', at(room, 0.55, 0.45))
      break
    }
    default:
      break
  }
  FURNISH.find(([re]) => re.test(nameText(room.name)))?.[1](room, items)
}

/** A living room beside the hall with the kitchen behind it: the television at the wall of the hall, the sofa across from it */
function livingAside(room: Room, items: Item[]) {
  const v = 0.7
  const unit = add(items, 'tvUnit', onWall(room, 'left', v, 'tvUnit'))
  unit.len = 2.2
  const tv = add(items, 'tv', { ...onWall(room, 'left', v, 'tv'), z: unit.z }, 0.5)
  tv.variant = 'stand'
  const x = room.x + Math.min(3.5, room.w * 0.56)
  add(items, 'rug', { x: x - 1.15, z: unit.z, rot: Math.PI / 2 })
  add(items, 'sofa', { x, z: unit.z, rot: -Math.PI / 2 })
  add(items, 'coffeeTable', { x: x - 1.3, z: unit.z, rot: Math.PI / 2 })
  add(items, 'armchair', { x: x - 1.1, z: unit.z - 1.75, rot: 0 })
  place(items, 'bookshelf', onWall(room, 'back', 0.13, 'bookshelf'))
  place(items, 'plant', { x: room.x + room.w - 0.5, z: room.z + room.d - 0.5, rot: 0 })
}

/** The garden along the front of a house: the trees at the side one does not look from, a hedge to the street, flowers by the wall */
function houseGarden(room: Room, items: Item[]) {
  const [left, front] = [room.x, room.z + room.d]
  place(items, 'tree', { x: left + 1.6, z: front - 1.9, rot: 0 }, { len: 4 })
  place(items, 'tree', { x: left + 4.3, z: front - 1.5, rot: 0 }, { len: 2.9, variant: 'olive' })
  const hedge = Math.min(4, (room.w - 1) / Math.max(1, Math.round(room.w / 4)))
  for (let x = left + 0.5 + hedge / 2; x + hedge / 2 <= left + room.w - 0.4; x += hedge) place(items, 'bush', { x, z: front - 0.4, rot: 0 }, { len: Math.floor(hedge * 20) / 20, variant: 'hedge' })
  const bed = room.parts?.[0]
  if (bed && bed.w >= 1.6) place(items, 'flowerBed', { x: bed.x + bed.w / 2, z: bed.z + 0.45, rot: 0 }, { len: Math.min(3, Math.floor((bed.w - 0.4) * 20) / 20) })
  place(items, 'flowerBed', { x: left + 1.8, z: room.z + 0.5, rot: 0 }, { len: 2.4 })
  if (!ctx?.rooms.some((r) => r.type === 'terrace')) place(items, 'outdoorTable', at(room, 0.6, 0.4))
}

/** The hall of a house: shoes and coats by the front door, something green where the corridor ends */
function furnishHall(room: Room, items: Item[]) {
  if (ctx?.ground) {
    const door = items.find((i) => i.kind === 'door' && !isWallOpening(i) && inRoom(room, i.x, i.z))
    if (door) place(items, 'doormat', { x: door.x, z: door.z - 0.45, rot: Math.PI })
    place(items, 'shoeCabinet', onWall(room, 'left', 0.62, 'shoeCabinet'))
    place(items, 'coatRack', { x: room.x + 0.32, z: room.z + room.d * 0.38, rot: Math.PI / 2 })
  }
  const corridor = room.parts?.[0]
  if (corridor) place(items, 'plant', { x: corridor.x + corridor.w - 0.4, z: corridor.z + 0.4, rot: 0 })
}

/** Adds a piece of furniture only where the placement rules allow it (a small room gets less) */
function place(items: Item[], kind: ItemKind, p: { x: number; z: number; rot: number }, more: Partial<Item> = {}) {
  const it: Item = { id: uid('it'), kind, x: p.x, z: p.z, rot: p.rot, ...more }
  if (!checkItem({ id: 'gen', name: '', rooms: ctx?.rooms ?? [], items }, it).ok) return null
  items.push(it)
  return it
}

const DINING = kw(/yemek odasi|dining|esszimmer|comedor|salle a manger|sala da pranzo|eetkamer|jadalni|sala de jantar|jedilnic|столовая|ダイニング|식당|餐厅|डाइनिंग/)
const STORAGE = kw(/kiler|depo\b|pantry|storage|store ?room|abstell|speisekammer|vorrat|despensa|trastero|cellier|debarras|dispensa|ripostiglio|berging|voorraad|spizarnia|schowek|arrecad|shramb|skladisc|\bklet\b|basement|keller|кладов|подвал|物置|納戸|창고|储藏|भंडार/)
const GYM = kw(/spor oda|\bgym\b|fitness|fitnes|sportraum|gimnasio|salle de sport|palestra|sportkamer|silownia|academia|ginasio|telovadnic|спортзал|ジム|헬스|健身/)

/** Furniture of rooms known by their name only, on top of the template of their type */
const FURNISH: [RegExp, (room: Room, items: Item[]) => unknown][] = [
  [
    DINING,
    (room, items) => {
      const c = at(room, 0.5, 0.52)
      place(items, 'diningTable', c, { len: 1.8 })
      for (const dx of [-0.45, 0.45]) {
        place(items, 'chair', { x: c.x + dx, z: c.z - 0.62, rot: 0 })
        place(items, 'chair', { x: c.x + dx, z: c.z + 0.62, rot: Math.PI })
      }
      place(items, 'tvUnit', onWall(room, 'left', 0.5, 'tvUnit'), { len: 1.6 })
      place(items, 'plant', { x: room.x + room.w - 0.5, z: room.z + room.d - 0.5, rot: 0 })
    },
  ],
  [
    LAUNDRY,
    (room, items) => {
      rowAlong(room, items, 'back', ['washer', 'dryer'], 0.3)
      place(items, 'laundryBasket', { x: room.x + 1.9, z: room.z + 0.45, rot: 0 })
      place(items, 'storageRack', onWall(room, 'left', 0.62, 'storageRack'))
      place(items, 'ironingBoard', { x: room.x + room.w - 0.9, z: room.z + room.d - 0.7, rot: 0 })
    },
  ],
  [
    KIDS,
    (room, items) => {
      place(items, 'desk', onWall(room, 'front', 0.74, 'desk'), { len: 1.1 })
      place(items, 'chair', { x: room.x + room.w * 0.74, z: room.z + room.d - 1.1, rot: 0 })
      place(items, 'pouf', at(room, 0.86, 0.5), { variant: 'beanbag' })
    },
  ],
  [
    GYM,
    (room, items) => {
      place(items, 'treadmill', at(room, 0.22, 0.45))
      place(items, 'weightBench', at(room, 0.68, 0.35))
      place(items, 'yogaMat', at(room, 0.5, 0.78, Math.PI / 2))
    },
  ],
  [
    STORAGE,
    (room, items) => {
      place(items, 'storageRack', onWall(room, 'back', 0.24, 'storageRack'))
      place(items, 'storageRack', onWall(room, 'back', 0.74, 'storageRack'))
    },
  ],
  [TECH_ROOM, (room, items) => place(items, 'storageRack', onWall(room, 'left', 0.7, 'storageRack'))],
]

/* ---------- windows ---------- */

/** Width, height and bottom edge (m) */
interface WindowSize {
  w: number
  h: number
  y: number
}
const HIGH = 2.1
const FLOOR_LENGTH = 0.08
/**
 * Windows of a room by type, the first size that finds a place: a house has windows, with or without sensors on them (a
 * window sensor of the room binds to one later). Floor-length ones in the living room, a small high one in the bathroom.
 */
const WINDOWS: Partial<Record<RoomType, { sizes: WindowSize[]; max: number; shade: string }>> = {
  living: { sizes: [{ w: 2.4, h: HIGH, y: FLOOR_LENGTH }, { w: 1.5, h: HIGH, y: FLOOR_LENGTH }, { w: 1.5, h: 1.2, y: 0.9 }], max: 2, shade: 'curtain' },
  kitchen: { sizes: [{ w: 1.4, h: 1.2, y: 0.9 }, { w: 0.9, h: 1.2, y: 0.9 }], max: 1, shade: 'roller' },
  bedroom: { sizes: [{ w: 1.8, h: 1.3, y: 0.9 }, { w: 1.2, h: 1.2, y: 0.9 }], max: 1, shade: 'curtain' },
  bathroom: { sizes: [{ w: 0.9, h: 0.6, y: 1.6 }], max: 1, shade: 'none' },
  office: { sizes: [{ w: 1.6, h: 1.2, y: 0.9 }, { w: 1, h: 1.2, y: 0.9 }], max: 1, shade: 'blinds' },
  other: { sizes: [{ w: 1.4, h: 1.2, y: 0.9 }, { w: 0.9, h: 1.2, y: 0.9 }], max: 1, shade: 'curtain' },
}
/** The hall of a house: at the ends of the corridor, on the upper floors above the stairs too */
const HALL_WINDOWS: (typeof WINDOWS)[RoomType] = { sizes: [{ w: 1.6, h: 1.2, y: 0.9 }, { w: 0.75, h: 1.2, y: 0.9 }], max: 3, shade: 'none' }
/** Furniture that stays below a window at the usual height */
const LOW: ItemKind[] = ['sofa', 'armchair', 'bed', 'nightstand', 'desk', 'chair', 'officeChair', 'diningTable', 'coffeeTable', 'roundTable', 'bathtub', 'toilet', 'sink', 'washer', 'dryer', 'dishwasher', 'shoeCabinet', 'pouf', 'plant', 'deskLamp', 'monitor']
/** Sides in the order they are tried: the back and left walls stay up in the usual view */
const SIDES: Side[] = ['back', 'left', 'right', 'front']

/** Outer walls of a room, longest usable part per side */
const outerRuns = (room: Room, rooms: Room[]) => wallRuns(room, rooms).filter((r) => !r.interior && !r.half)

/** A free place for a window of this size in an outer wall, the middle of the wall first; null if there is none. over: also above a kitchen counter, whose wall cabinets make way for it */
function windowSpot(room: Room, rooms: Room[], items: Item[], size: WindowSize, sides: Side[], over = false): Item | null {
  const level = { id: 'gen', name: '', rooms, items }
  for (const side of sides)
    for (const run of outerRuns(room, rooms).filter((r) => r.side === side)) {
      const reach = (run.a1 - run.a0 - size.w) / 2 - 0.25
      for (let k = 0; k * 0.25 <= reach + 1e-6; k++)
        for (const d of k ? [k * 0.25, -k * 0.25] : [0]) {
          const at = atRun(run, (run.a0 + run.a1) / 2 + d, 'window')
          const it: Item = { id: uid('it'), kind: 'window', ...at, y: size.y - 0.9 || undefined, len: size.w, len2: size.h }
          if (!checkItem(level, it).ok) continue
          // Nothing tall right in front of it, and nothing at all in front of a floor-length one
          const [fx, fz] = [Math.sin(at.rot), Math.cos(at.rot)]
          const [hx, hz] = [Math.abs(fz) * (size.w / 2 + 0.05) + Math.abs(fx) * 0.35, Math.abs(fx) * (size.w / 2 + 0.05) + Math.abs(fz) * 0.35]
          const [cx, cz] = [at.x + fx * 0.2, at.z + fz * 0.2]
          const covered = items.some((o) => {
            if (o.kind === 'door' || ctx?.keep?.has(o.id) || (LOW.includes(o.kind) && size.y > 0.5) || (over && o.kind === 'kitchenCounter')) return false
            const layer = layerOf(o.kind, o.y, o.variant, o.mount)
            if (layer === 'rug' || layer === 'ceiling') return false
            return footprints(o).some((b) => b.minX < cx + hx && b.maxX > cx - hx && b.minZ < cz + hz && b.maxZ > cz - hz)
          })
          if (!covered) return it
        }
    }
  return null
}

function addWindows(type: RoomType, room: Room, rooms: Room[], items: Item[]) {
  const want = ctx?.hall ? HALL_WINDOWS : WINDOWS[type]
  if (!want) return
  let left = want.max
  // One per outer wall
  for (const side of SIDES) {
    if (!left) return
    for (const size of want.sizes) {
      const it = windowSpot(room, rooms, items, size, [side])
      if (!it) continue
      items.push(want.shade === 'curtain' ? it : { ...it, variant: want.shade })
      left--
      break
    }
  }
  // A kitchen whose only outer wall is the one it stands at: a window above the worktop
  const above = type === 'kitchen' && left === want.max ? windowSpot(room, rooms, items, { w: 0.9, h: 1, y: 1.1 }, SIDES, true) : null
  if (above) items.push({ ...above, variant: 'none' })
}

/* ---------- entity → item kind ---------- */

/** "Kitchen plug Switch" of the integrations that call each of their switches that, in the language of the home: without the last word */
const ownName = (e: HassEntity) => nameText(friendlyName(e).replace(/\s*\S+$/, ''))

/**
 * Suggested item kind for an entity; null if it does not belong in the plan. model: manufacturer and model from the
 * device registry (HaRegistry.entityModel). A HomePod named after its room ("Living Room") is only recognized by its model.
 */
export function kindFor(e: HassEntity, model = ''): ItemKind | null {
  const d = domainOf(e.entity_id)
  const n = thingText(nameText(`${keyName(e.entity_id)} ${friendlyName(e)} ${d}.${idName(e.entity_id)}`))
  // A door in the garage, as its name and its area say it
  const bigDoor = OPENER.test(n) && GARAGE.test(nameText(e.entity_id))
  const dc = String(e.attributes.device_class ?? '')
  // Settings of a device that look like one
  if (d === 'light' && /segment/.test(n)) return null
  if (d === 'switch' && /adguard|alarm|permit|dreamview|music mode|zigbee|bridge|güncelle|update|sonoff 10023|do not disturb|child lock|auto.?update|led indicator|internet ?(access|zugang)|wake on lan|\bwol\b|\bpoe\b|port ?forward|parental|\bwi ?fi\b|\bwlan\b|\bvpn\b/.test(n)) return null
  // Machines and special devices by name (recognize.ts)
  const named = namedKind(e)
  if (named !== undefined) return named
  switch (d) {
    case 'light':
      if (XMAS_TREE.test(n)) return 'christmasTree'
      if (DIFFUSER.test(n)) return 'diffuser'
      if (CEILING_FAN.test(n)) return 'ceilingFan'
      if (any(LED_STRIP, /backlight/).test(n)) return 'ledStrip'
      if (any(WALL_LIGHT, WALL).test(n)) return 'wallLight'
      if (MIRROR.test(n)) return 'mirrorLight'
      if (any(DESK, /настольн|台灯/).test(n)) return 'deskLamp'
      if (any(FLOOR_LAMP, /floor/).test(n)) return 'floorLamp'
      if (FIREPLACE.test(n)) return 'fireplace'
      if (POOL.test(n)) return 'pool'
      // Front of the house and street: street lamp
      if (STREET_LAMP.test(n)) return 'streetLamp'
      if (STRING_LIGHTS.test(n)) return 'stringLights'
      if (OUTDOOR.test(n)) return 'gardenLight'
      if (CEILING_LIGHT.test(n)) return 'ceilingLight'
      if (TRACK_LIGHT.test(n)) return 'trackLight'
      if (TABLE_LAMP.test(n)) return 'tableLamp'
      return 'pendant'
    case 'switch':
      if (any(TV, /tcl|samsung tv/).test(n)) return 'tv'
      if (CONSOLE.test(n)) return 'console'
      if (MONITOR.test(n)) return 'monitor'
      if (CAMERA.test(n)) return DESK_CAM.test(n) ? 'deskCamera' : 'camera'
      // Charging plug of a stick vacuum ("Dyson vacuum"), not of a robot vacuum
      if (VACUUM.test(n) && !ROBOT.test(n)) return 'stickVacuum'
      if (WATER_HEATER.test(n)) return 'waterHeater'
      if (POOL.test(n)) return 'pool'
      if (HOT_TUB.test(n)) return 'hotTub'
      if (FOUNTAIN.test(n)) return 'fountain'
      if (XMAS_TREE.test(n)) return 'christmasTree'
      if (OUTDOOR_SHOWER.test(n)) return 'outdoorShower'
      if (SPRINKLER.test(n)) return 'sprinkler'
      if (GRILL.test(n)) return 'grill'
      if (EV_CHARGER.test(n)) return 'evCharger'
      if (FLOOR_HEATING.test(n)) return 'thermostat'
      // A garage door opener: the name says door, or nothing but garage. The garage's light, pump and sockets are not its door
      if ((bigDoor || (GARAGE.test(nameText(friendlyName(e))) && !/\s/.test(friendlyName(e)))) && !any(LAMP, OUTLET, FAN, SPACE_HEATER, HEATER, COMPUTER, SPEAKER, SIREN).test(n)) return 'garageDoor'
      // The boiler hangs on the wall with its own model; radiators are grouped with it
      if (BOILER.test(n)) return 'boiler'
      // Towel warmer before radiator: a "towel radiator" is a towel warmer
      if (TOWEL_WARMER.test(n)) return 'towelWarmer'
      if (any(/kuru kontak/, RADIATOR).test(n)) return 'radiator'
      if (FIREPLACE.test(n)) return 'fireplace'
      if (COFFEE.test(n)) return 'coffeeMachine'
      if (KETTLE.test(n)) return 'kettle'
      if (MICROWAVE.test(n)) return 'microwave'
      if (AIR_FRYER.test(n)) return 'airFryer'
      if (BLENDER.test(n)) return 'blender'
      if (LASER_PROJECTOR.test(n)) return 'laserProjector'
      if (PROJECTOR.test(n)) return 'projector'
      if (ROUTER.test(n)) return 'router'
      if (/\bnas\b|synology|qnap/.test(n)) return 'nas'
      if (PRINTER.test(n)) return 'printer'
      if (PET_FEEDER.test(n)) return 'petFeeder'
      if (DEHUMIDIFIER.test(n)) return 'dehumidifier'
      if (PURIFIER.test(n)) return 'airPurifier'
      if (any(SPACE_HEATER, HEATER).test(n)) return 'heater'
      if (SIREN.test(n)) return 'siren'
      if (COMPUTER.test(n)) return 'computer'
      if (SPEAKER.test(n)) return 'speaker'
      // Before the washer: "dishwasher" contains "washer"
      if (DISHWASHER.test(n)) return 'dishwasher'
      if (WASHER.test(n)) return 'washer'
      if (DRYER.test(n)) return 'dryer'
      if (OVEN.test(n)) return 'oven'
      // Numbered outlets (Outlet 1, outlet_2): outlets of a smart power strip, gathered into one item below
      if (OUTLET.test(n)) return 'powerStrip'
      if (WATER_DISPENSER.test(n)) return 'waterDispenser'
      if (AC.test(n)) return 'acUnit'
      if (DIFFUSER.test(n)) return 'diffuser'
      if (dc !== 'outlet' && WALL_SWITCH.test(keyName(e.entity_id) === 'switch' ? ownName(e) : n)) return 'wallSwitch'
      if (any(BED_HEADBOARD, BEDSIDE).test(n)) return 'wallLight'
      if (WALL_LIGHT.test(n)) return 'wallLight'
      if (MIRROR.test(n)) return 'mirrorLight'
      if (DESK_LAMP.test(n)) return 'deskLamp'
      if (FLOOR_LAMP.test(n)) return 'floorLamp'
      if (CEILING_FAN.test(n)) return 'ceilingFan'
      if (CHANDELIER.test(n)) return 'pendant'
      if (LED_STRIP.test(n)) return 'ledStrip'
      if (FAN.test(n)) return 'fan'
      if (LAMP.test(n)) return 'floorLamp'
      return 'plug'
    case 'media_player':
      // Accounts and pages that play are no things
      if (/\bspotify\b|browser ?mod|\bplex\b|jellyfin|\bemby\b/.test(`${n} ${foldName(model)}`)) return null
      if (STREAMER.test(`${n} ${foldName(model)}`)) return 'streamingBox'
      if (/homepod|home pod/.test(`${n} ${foldName(model)}`)) return 'homepod'
      if (/soundbar|sonos arc|sonos beam|playbar/.test(`${n} ${foldName(model)}`)) return 'soundbar'
      if (LASER_PROJECTOR.test(`${n} ${foldName(model)}`)) return 'laserProjector'
      if (PROJECTOR.test(n)) return 'projector'
      if (any(/echo|alexa|google home|nest (hub|mini|audio)|sonos/, SPEAKER).test(`${n} ${foldName(model)}`)) return 'speaker'
      return CONSOLE.test(n) ? 'console' : 'tv'
    case 'climate':
      if (FIREPLACE.test(n)) return 'fireplace'
      if (any(SPACE_HEATER, /electric heater/).test(n)) return 'heater'
      if (any(VALVE, FLOOR_HEATING).test(n)) return 'thermostat'
      if (BOILER.test(n)) return 'boiler'
      if (TOWEL_WARMER.test(n)) return 'towelWarmer'
      if (POOL.test(n)) return 'pool'
      if (any(THERMOSTAT, RADIATOR, HEATER).test(n)) return 'radiator'
      // Without a hint in the name the modes tell: what cannot cool is heating
      return Array.isArray(e.attributes.hvac_modes) && !AC.test(n) && !e.attributes.hvac_modes.some((m) => ['cool', 'heat_cool', 'dry', 'fan_only'].includes(String(m))) ? 'radiator' : 'acUnit'
    case 'water_heater':
      if (POOL.test(n)) return 'pool'
      return BOILER.test(n) ? 'boiler' : 'waterHeater'
    case 'valve':
      if (FOUNTAIN.test(n)) return 'fountain'
      if (OUTDOOR_SHOWER.test(n)) return 'outdoorShower'
      if (any(SPRINKLER, GARDEN, LAWN).test(n)) return 'sprinkler'
      return any(WATER, MAIN).test(n) ? 'waterValve' : null
    case 'lawn_mower':
      return 'lawnMower'
    case 'device_tracker':
      // Vehicle location (Tesla, BMW... integrations); phone locations are not put in the plan
      if (MOTORCYCLE.test(n)) return 'motorcycle'
      return CAR.test(n) ? 'car' : null
    case 'siren':
      return 'siren'
    case 'humidifier':
      if (DEHUMIDIFIER.test(n)) return 'dehumidifier'
      if (HUMIDIFIER.test(n) && !any(DIFFUSER, /aroma/).test(n)) return 'humidifier'
      return 'diffuser'
    case 'fan':
      if (any(PURIFIER, /temizleyici/).test(n)) return 'airPurifier'
      return CEILING_WORDS.test(n) ? 'ceilingFan' : 'fan'
    case 'vacuum':
      return STICK_VACUUM.test(n) ? 'stickVacuum' : 'robotVacuum'
    case 'camera':
      if (DOORBELL.test(n)) return 'doorbell'
      return DESK_CAM.test(n) ? 'deskCamera' : 'camera'
    case 'alarm_control_panel':
      return 'alarmPanel'
    case 'lock':
      return 'door'
    case 'cover':
      // "Screens" are also fabric shades in front of windows
      if (PROJECTOR.test(n) || (SCREEN.test(n) && !['shade', 'blind', 'curtain', 'shutter', 'awning'].includes(dc))) return 'projectorScreen'
      if (dc === 'garage' || ((bigDoor || GARAGE.test(n)) && !['window', 'shutter', 'blind', 'shade', 'curtain'].includes(dc))) return 'garageDoor'
      if (dc === 'gate' || GATE.test(n)) return 'drivewayGate'
      if (dc === 'awning' || AWNING.test(n)) return 'awning'
      if (dc === 'window' && ROOF_WINDOW.test(n)) return 'skylight'
      return /garage|door|gate/.test(dc) ? 'door' : 'window'
    case 'binary_sensor':
      if (dc === 'window') return 'window'
      if (dc === 'garage_door') return 'garageDoor'
      if (dc === 'door') return GARAGE.test(n) && GATE_LIKE.test(n) ? 'garageDoor' : 'door'
      if (dc === 'opening') return WINDOW.test(n) ? 'window' : 'door'
      if (dc === 'motion' || dc === 'occupancy' || dc === 'presence') return 'motionSensor'
      if (dc === 'vibration') return 'vibrationSensor'
      if (dc === 'smoke' || dc === 'gas' || dc === 'carbon_monoxide') return 'smokeDetector'
      if (dc === 'moisture') return 'leakSensor'
      if (MAILBOX.test(n)) return 'mailbox'
      // Ping sensor of a computer (HA > Ping)
      if (dc === 'connectivity' && any(COMPUTER, /\bmac\b|windows/).test(n)) return 'computer'
      if (dc === 'connectivity' && ROUTER.test(n)) return 'router'
      return null
    case 'plant':
      return 'plant'
    case 'sensor':
      if (isSoil(e)) return 'plant'
      if (['carbon_dioxide', 'pm25', 'aqi', 'volatile_organic_compounds'].includes(dc)) return 'airQuality'
      // The panels themselves lie on the roof (houseLook.ts > solarOf); their inverter hangs in the house
      if (dc === 'power' ? powerRole(e)?.role === 'solar' : dc === 'energy' && SOLAR.test(n)) return 'solarInverter'
      if (dc === 'power' ? powerRole(e)?.role === 'battery' : isHomeStore(e)) return 'homeBattery'
      return dc === 'temperature' ? 'tempSensor' : null
    default:
      return null
  }
}

/** A window in the roof, opened by its motor */
const ROOF_WINDOW = kw(/skylight|velux|roof ?window|dachfenster|dachflaechenfenster|dachluke|strešn|stresn|lucernario|claraboya|fenetre de toit|dakraam|okno dachow|claraboia|мансардн|天窓|천창|天窗/)

/** What each entity is to the device it comes from (deviceParts.ts): a camera with its sensors and switches is one item */
export const rolesOf = (registry: HaRegistry | null | undefined, entities: Entities) => deviceRoles(registry, entities, kindFor)

/** A garage's big door, as opposed to the door between the garage and the house */
const OPENER = kw(/door|open|gate|garagentor|\btor\b|port[aeo]|puerta|deur|brama|drzwi|vrat|kapi|ворот|двер|ドア|扉|シャッター|문|门|門|दरवाज/)
const GATE_LIKE = kw(/garage ?door|garagentor|garazn[aei]|porton|porte de garage|porta garage|garagedeur|brama|portao|garaj kapi|гаражн.. ворота/)

/** Model of the kind as told by the entity: HomePod mini or HomePod ("mini" in the model or the name), and so on. */
export function variantFor(kind: ItemKind, e: HassEntity, model = ''): string | undefined {
  const s = foldName(`${model} ${friendlyName(e)} ${idName(e.entity_id)}`)
  if (kind === 'homepod') return /mini/.test(s) ? 'mini' : 'full'
  if (kind === 'console') return /xbox/.test(s) ? 'xbox-v' : 'ps5-v'
  if (kind === 'computer') return /mac ?mini/.test(s) ? 'mini' : LAPTOP.test(s) ? 'laptop' : /imac/.test(s) ? 'imac' : 'tower'
  if (kind === 'smokeDetector') return e.attributes.device_class === 'gas' ? 'gas' : e.attributes.device_class === 'carbon_monoxide' ? 'co' : 'smoke'
  if (kind === 'speaker') return /nest|google/.test(s) ? 'nest' : /sonos/.test(s) ? 'sonos' : 'echo'
  if (kind === 'motorcycle') return SCOOTER.test(s) ? 'scooter' : 'motorbike'
  if (kind === 'car') return /suv|x5|q7|model y|range|tiguan|sportage|tucson/.test(s) ? 'suv' : 'sedan'
  return undefined
}

/** What the entity tells about the item beside its kind: its model, its size, underfloor heating, the type of shade */
export const extraFor = (kind: ItemKind, e: HassEntity, model = ''): Partial<Item> => {
  const variant = variantFor(kind, e, model)
  return { ...(variant ? { variant } : {}), ...namedExtra(kind, e) }
}

/** A HomePod named after its room ("Living Room", the name from the Apple Home app) is called by its model on the card. */
export function modelName(kind: ItemKind, name: string, roomName?: string, variant?: string) {
  if (kind === 'homepod' && roomName && lower(name) === lower(roomName)) return variant === 'mini' ? 'HomePod mini' : 'HomePod'
  return undefined
}

/**
 * Free spot for a small device on a surface in the room (desk, unit, nightstand...): tried along the surface from the
 * ends toward the middle, skipping spots that already hold another item.
 */
function surfaceSpot(here: Item[], kind: ItemKind, kinds: ItemKind[], fits: (c: { kind: ItemKind; x: number; z: number; rot: number; y: number }) => boolean) {
  const half0 = CATALOG[kind].size[0] / 2 + 0.03
  for (const k of kinds) {
    for (const s of here.filter((i) => i.kind === k)) {
      const half = Math.max(0, (s.len ?? CATALOG[k].size[0]) / 2 - half0)
      // On a kitchen counter not in the sink and not on the hob
      const wet = s.kitchen?.base ? kitchenRuns(here, s)[0].sections.filter((u) => u.type === 'sink' || u.type === 'hob' || u.type === 'range') : []
      for (const f of [1, -1, 0.7, -0.7, 0.35, -0.35, 0]) {
        const lx = half * f
        if (wet.some((u) => Math.abs(lx - u.x) < u.w / 2 + half0 - 0.06)) continue
        const at = { x: s.x + lx * Math.cos(s.rot), z: s.z - lx * Math.sin(s.rot), rot: s.rot }
        const top = surfaceAt(here, at.x, at.z)
        if (!top || top.item.id !== s.id || !fits({ kind, ...at, y: top.y })) continue
        return { p: at, y: top.y }
      }
    }
  }
  return null
}

/** Preferred surfaces of devices placed on surfaces (automatic plan): kitchen appliances on the counter, speakers on the unit... */
const ON_SURFACE: Partial<Record<ItemKind, ItemKind[]>> = {
  smartButton: ['nightstand', 'coffeeTable', 'shoeCabinet', 'desk', 'dresser', 'tvUnit', 'roundTable', 'kitchenCounter'],
  laserProjector: ['tvUnit', 'shoeCabinet', 'dresser'],
  coffeeMachine: ['kitchenCounter'],
  kettle: ['kitchenCounter'],
  microwave: ['kitchenCounter'],
  airFryer: ['kitchenCounter'],
  blender: ['kitchenCounter'],
  toaster: ['kitchenCounter'],
  multicooker: ['kitchenCounter'],
  standMixer: ['kitchenCounter', 'kitchenIsland'],
  smartGarden: ['kitchenCounter', 'shoeCabinet', 'dresser'],
  smartDisplay: ['nightstand', 'kitchenCounter', 'desk', 'shoeCabinet'],
  voiceAssistant: ['tvUnit', 'nightstand', 'kitchenCounter', 'desk', 'shoeCabinet'],
  avReceiver: ['tvUnit'],
  turntable: ['tvUnit', 'dresser', 'shoeCabinet'],
  streamingBox: ['tvUnit'],
  irBlaster: ['tvUnit', 'shoeCabinet', 'nightstand'],
  smartHub: ['tvUnit', 'shoeCabinet', 'desk'],
  vrHeadset: ['desk', 'tvUnit', 'nightstand'],
  pixelClock: ['desk', 'nightstand', 'tvUnit', 'shoeCabinet'],
  candles: ['coffeeTable', 'diningTable', 'nightstand'],
  toothbrush: ['washbasin'],
  speaker: ['tvUnit', 'nightstand', 'desk', 'dresser', 'shoeCabinet'],
  soundbar: ['tvUnit'],
  computer: ['desk'],
  router: ['tvUnit', 'shoeCabinet', 'desk', 'dresser'],
  nas: ['tvUnit', 'desk', 'shoeCabinet'],
  printer: ['desk', 'dresser'],
  tableLamp: ['nightstand', 'dresser', 'desk'],
  airQuality: ['desk', 'nightstand', 'tvUnit'],
  humidifier: ['nightstand', 'dresser', 'desk'],
}

const SINGLETON: ItemKind[] = ['tv', 'console', 'radiator', 'boiler', 'diffuser', 'robotVacuum', 'door', 'tempSensor', 'alarmPanel', 'thermostat', 'powerMeter', 'solarInverter', 'smartHub']
const DOMAIN_ORDER = ['climate', 'water_heater', 'media_player', 'assist_satellite', 'humidifier', 'light', 'fan', 'vacuum', 'lawn_mower', 'cover', 'valve', 'lock', 'alarm_control_panel', 'siren', 'camera', 'device_tracker', 'remote', 'binary_sensor', 'event', 'plant', 'sensor', 'switch']

/** Rooms a device goes to when Home Assistant names no area for it, best first: rooms by name, then by type */
const HOME_OF: [ItemKind[], (RegExp | RoomType)[]][] = [
  [['boiler', 'waterHeater', 'bufferTank', 'manifold', 'waterSoftener', 'waterPump', 'flowMeter', 'ventilation', 'fuseBox', 'solarInverter', 'homeBattery', 'powerMeter', 'ups', 'serverRack', 'smartHub', 'waterValve'], [TECH_ROOM, 'garage', 'other', 'entrance', 'kitchen']],
  [['washer', 'dryer', 'ironingBoard'], [LAUNDRY, 'bathroom', TECH_ROOM, 'other', 'kitchen']],
  [['fridge', 'freezer', 'wineFridge', 'oven', 'stove', 'cookerHood', 'rangeHood', 'dishwasher', 'microwave', 'coffeeMachine', 'kettle', 'airFryer', 'blender', 'toaster', 'multicooker', 'standMixer', 'waterDispenser', 'smartGarden'], ['kitchen']],
  [['toothbrush', 'bathScale', 'towelWarmer', 'exhaustFan'], ['bathroom']],
  [['robotVacuum'], ['living', 'entrance', 'other']],
  [['stickVacuum'], [TECH_ROOM, LAUNDRY, 'entrance', 'other', 'kitchen']],
  [['plant'], ['living', 'office', 'other', 'bedroom']],
  [['alarmPanel', 'doorbell', 'intercom', 'keypad', 'chime', 'accessPoint'], ['entrance', 'other', 'living']],
  [['acUnit', 'radiator', 'thermostat', 'tv', 'laserProjector', 'avReceiver', 'subwoofer', 'soundbar', 'voiceAssistant', 'irBlaster', 'router', 'woodStove', 'fireplace', 'turntable'], ['living']],
  [['car', 'evCharger', 'parkingSensor', 'motorcycle', 'bicycle', 'eScooter', 'garageDoor', 'generator', 'tractor'], ['garage', 'garden', 'terrace']],
  [['heatPump', 'acOutdoor', 'drivewayGate', 'gate', 'barrier', 'carport', 'caravan', 'windTurbine', 'pizzaOven', 'beehive', 'well', 'satelliteDish', 'pool', 'hotTub', 'sauna', 'sprinkler', 'irrigation', 'lawnMower', 'gardenLight', 'streetLamp', 'stringLights', 'floodlight', 'grill', 'solarPanel', 'weatherStation', 'mailbox', 'parcelBox', 'greenhouse', 'gardenShed', 'chickenCoop', 'rainBarrel', 'hoseReel', 'fountain', 'outdoorShower', 'patioHeater', 'birdFeeder', 'awning'], ['garden', 'terrace', 'balcony']],
]

const WALL_PREF: Partial<Record<ItemKind, Side[]>> = {
  acUnit: ['back', 'left', 'right'],
  radiator: ['front', 'left', 'right'],
  boiler: ['back', 'left', 'right'],
  camera: ['back', 'left'],
  motionSensor: ['front', 'left', 'right'],
  tempSensor: ['left', 'right', 'front'],
  wallSwitch: ['front', 'left'],
  plug: ['left', 'right', 'front', 'back'],
  wallLight: ['back', 'left', 'right'],
  ledStrip: ['back', 'left'],
  mirrorLight: ['back'],
  window: ['back', 'left', 'right'],
  door: ['front', 'left'],
  garageDoor: ['front', 'left', 'right', 'back'],
  alarmPanel: ['front', 'left'],
}

/** One more entity of an item that has some; the item is called by what the names have in common ("Fridge door", "Fridge temperature") */
function join(item: Item, e: HassEntity) {
  const words = (item.name ?? '').split(/\s+/)
  const other = friendlyName(e).split(/\s+/)
  let n = 0
  while (n < words.length && n < other.length && lower(words[n]) === lower(other[n])) n++
  const name = words.slice(0, n).join(' ')
  Object.assign(item, withBinding(item, e.entity_id), name.length > 2 ? { name } : {})
}

/** The front door, by the name of its lock or contact */
const FRONT_DOOR =
  /front.?door|main door|entrance|haustur|haustuer|eingang|wohnungstur|puerta (principal|de entrada)|porte d.entree|portone|porta d.ingresso|voordeur|drzwi (wejsciowe|frontowe)|porta (da frente|principal|de entrada)|vhodn[aei] vrat|ulazna vrata|входн|giris kapi|dis kapi|(मुख्य|सामने का) दरवाज|玄関|현관|入户门|大门|前门/
/** Whether something is called the front door, in any of the 15 languages */
export const isFrontDoor = (name: string) => FRONT_DOOR.test(nameText(name))

const DOOR_WORDS = kw(/^(kapi|kilit|sensor|sensoru|door|lock|contact|smart|tur|tuer|schloss|turschloss|kontakt|puerta|cerradura|porte|serrure|porta|serratura|deur|slot|drzwi|zamek|fechadura|vrata|kljucavnica|senzor|дверь|замок|датчик|)$/)
/** Whether two names mean the same door: they share a word that is not just "door" or "lock" */
const sameDoor = (a: string, b: string) => {
  const words = (s: string) => plainName(s).split(/[^\p{L}\p{N}]+/u).filter((w) => !DOOR_WORDS.test(w))
  const other = words(b)
  return words(a).some((w) => other.includes(w))
}

export interface GenerateResult {
  layout: Layout
  /** Entities skipped because they could not be placed or are duplicates */
  unplaced: string[]
}

/* ---------- the house: floors and rooms ---------- */

interface Typed {
  area: HaArea
  type: RoomType
}

/** A floor of the house with its areas; elevation 0 is the ground floor */
interface Storey {
  name: string
  elevation: number
  areas: Typed[]
}

/** A floor of the plan while it is furnished */
interface Floor {
  id: string
  name: string
  elevation: number
  rooms: Room[]
  items: Item[]
}

/** The rooms before they are furnished */
interface Laid {
  /** The ground floor first */
  floors: Floor[]
  types: Map<string, RoomType>
  /** A house of planHouse: its halls lead on to all other rooms, `aside` are its living rooms beside the hall */
  house?: { halls: Set<string>; aside: Set<string>; driveway?: Room }
  /** Items that only keep a place free while the house is furnished: the hole above the stairs, the steps before them */
  keep: Set<string>
}

const BASEMENT_FLOOR = kw(/\bklet\b|podzemlj|bodrum|basement|cellar|lower ground|keller|untergeschoss|\bug\b|sotano|sous.?sol|\bcave\b|seminterrat|interrat|cantina|kelder|souterrain|piwnic|suteren|subsolo|\bcave\b|подвал|цоколь|地下|지하|तहखान/)
const GROUND_FLOOR = kw(/pritlic|zemin kat|giris kat|ground|main floor|erdgeschoss|\beg\b|parterre|planta baja|\bpb\b|rez.de.chaussee|\brdc\b|piano terra|pianterreno|begane grond|\bparter\b|terreo|res.do.chao|1 этаж|первый этаж|1階|一階|1층|一楼|1楼|底层|भूतल/)
const ATTIC_FLOOR = kw(/mansard|podstres|cati kati|tavan arasi|attic|\bloft\b|dachgeschoss|dachboden|\bdg\b|atico|desvan|grenier|combles|soffitta|sottotetto|zolder|poddasz|strych|sotao|чердак|мансард|屋根裏|ロフト|다락|阁楼|अटारी/)
/** Halls: rooms one passes through on the way to others */
const CORRIDOR = kw(/koridor|corridor|hallway|\bhall\b|\bflur\b|couloir|pasillo|corridoio|\bgang\b|korytarz|corredor|hodnik|коридор|холл|廊下|복도|走廊|गलियारा/)
const STAIRCASE = kw(/stopnisc|stopnice|merdiven|stair|landing|treppe|escalera|escalier|\bpalier\b|\bscal[ae]\b|\btrap\b|trappenhuis|overloop|klatka|schody|escada|лестниц|階段|계단|楼梯|सीढ़/)

/**
 * The floors of Home Assistant as floors of the house, lowest first; elevation 0 is the ground floor. Many people leave the
 * level of a floor empty, so its name counts too. A garden is on the ground, whatever floor it was put on, and so is all
 * that is on no floor. Floors without an indoor room do not count: one floor is a house without floors.
 */
function storeysOf(typed: Typed[], floors: HaFloor[]): Storey[] {
  const named = (f: HaFloor, words: RegExp) => words.test(nameText(f.name))
  const rank = (f: HaFloor) => f.level ?? (named(f, BASEMENT_FLOOR) ? -1 : named(f, GROUND_FLOOR) ? 0 : named(f, ATTIC_FLOOR) ? 50 : Number(f.name.match(/\d+/)?.[0] ?? 1))
  const used = floors.filter((f) => typed.some((ty) => ty.area.floor_id === f.floor_id && !ROOM_KIND[ty.type])).sort((a, b) => rank(a) - rank(b))
  if (used.length < 2) return [{ name: used[0]?.name ?? '', elevation: 0, areas: typed }]
  let ground = used.findIndex((f) => named(f, GROUND_FLOOR) && !named(f, BASEMENT_FLOOR))
  if (ground < 0) ground = used.findIndex((f) => rank(f) >= 0 && !named(f, BASEMENT_FLOOR))
  if (ground < 0) ground = used.length - 1
  const storeys = used.map((f, i): Storey => ({ name: f.name, elevation: i - ground, areas: [] }))
  for (const ty of typed) {
    const s = storeys[used.findIndex((f) => f.floor_id === ty.area.floor_id)]
    const down = !s || ty.type === 'garden' || (ty.type === 'garage' ? s.elevation > 0 : ROOM_KIND[ty.type] && s.elevation < 0)
    ;(down ? storeys[ground] : s).areas.push(ty)
  }
  return storeys
}

const INDOOR_USES: RoomUse[] = ['dining', 'kids', 'laundry', 'storage', 'gym', 'tech', 'wc']
const useOf = ({ area, type }: Typed): RoomUse => {
  const use = roomUseOf(area.name)
  return !ROOM_KIND[type] && INDOOR_USES.includes(use) ? use : type
}

/** Width and depth of the rooms of a house (m) before they are fitted into its rows */
const HOUSE_SIZE: Record<RoomUse, [number, number]> = {
  living: [6, 4.2],
  kitchen: [4.6, 4.2],
  dining: [3.6, 4.2],
  bedroom: [4.2, 4.2],
  kids: [4, 4],
  bathroom: [2.7, 3],
  wc: [1.75, 2.4],
  office: [3.4, 3.4],
  laundry: [2.6, 3],
  tech: [2.8, 3],
  storage: [2.3, 3],
  gym: [3.8, 4],
  other: [3.4, 3.6],
  entrance: [2.5, 3],
  garage: [3.75, 6],
  garden: [8, 6],
  balcony: [3.5, 1.5],
  terrace: [5, 4],
}

/** A house laid out by housePlan.ts, with its stairs, doors and passages; null when it has too many rooms for that */
function layHouse(storeys: Storey[], withDoor: (area: HaArea) => boolean): Laid | null {
  interface Draft {
    id: string
    name: string
    type: RoomType
    use: RoomUse
    floor: FloorMaterial
    area?: HaArea
  }
  const draft = (name: string, type: RoomType, use: RoomUse, area?: HaArea): Draft => ({ id: uid('room'), name, type, use, floor: FLOOR[type], area })
  const ground = storeys.find((s) => s.elevation === 0)!
  const order = [ground, ...storeys.filter((s) => s !== ground)]
  const several = order.length > 1
  const keep = new Set<string>()

  const drafts = order.map((s) => {
    const rooms = s.areas.map((ty) => draft(ty.area.name, ty.type, useOf(ty), ty.area))
    // The hall, and an entry before it when Home Assistant has both
    const through = rooms.filter((r) => r.type === 'entrance' || (several && STAIRCASE.test(nameText(r.name))))
    if (!through.length) {
      const own = draft(t('Hallway'), 'entrance', 'entrance')
      rooms.push(own)
      through.push(own)
    }
    const door = through.length > 1 ? through.find((r) => r.area && withDoor(r.area)) : undefined
    const others = through.filter((r) => r !== door)
    const hall = others.find((r) => CORRIDOR.test(nameText(r.name))) ?? others[0]
    const entry = door ?? others.find((r) => r !== hall)
    for (const r of [hall, entry]) if (r) Object.assign(r, { type: 'entrance', floor: FLOOR.entrance })
    const of = (type: RoomType) => rooms.filter((r) => r.type === type)
    const garages = of('garage')
    const gardens = of('garden')
    const decks = [...of('terrace'), ...of('balcony')]
    // The yard before the garage: an area of Home Assistant when there is a garden besides it
    let yard = s === ground && garages.length && gardens.length > 1 ? gardens.find((r) => YARD.test(nameText(r.name))) : undefined
    if (yard) yard.floor = 'paving'
    else if (s === ground && garages.length && (gardens.length || decks.length)) {
      yard = { ...draft(t('Driveway'), 'garden', 'garden'), floor: 'paving' }
      rooms.push(yard)
    }
    const wish = (r: Draft): Wish => ({ id: r.id, use: r.use, w: HOUSE_SIZE[r.use][0], d: HOUSE_SIZE[r.use][1] })
    const wishes: FloorWish = {
      rooms: rooms.filter((r) => !ROOM_KIND[r.type] && r !== hall && r !== entry).map(wish),
      hall: hall.id,
      entry: entry?.id,
      garages: garages.map(wish),
      decks: decks.map(wish),
      gardens: gardens.filter((r) => r !== yard).map(wish),
      driveway: yard?.id,
    }
    return { rooms, hall, entry, yard, wishes }
  })
  const plan = planHouse(drafts.map((d) => d.wishes))
  if (!plan) return null

  // Center the house on the origin
  const b = rectBounds([...plan.rooms.values()].flatMap((r) => [r, ...(r.parts ?? [])]))
  const ox = -Math.round(((b.minX + b.maxX) / 2) * 4) / 4
  const oz = -Math.round(((b.minZ + b.maxZ) / 2) * 4) / 4
  const types = new Map<string, RoomType>()
  const halls = new Set<string>()
  let driveway: Room | undefined
  const floors = order.map((s, n): Floor => {
    const { yard, hall, entry } = drafts[n]
    const rooms = drafts[n].rooms
      .filter((r) => plan.rooms.has(r.id))
      .sort((p, q) => ORDER.indexOf(p.type) - ORDER.indexOf(q.type))
      .map((r) => {
        types.set(r.id, r.type)
        const kind = ROOM_KIND[r.type]
        const room: Room = { id: r.id, name: r.name, ...plan.rooms.get(r.id)!, floor: r.floor, ...(r.area ? { areaId: r.area.area_id } : {}), ...(kind ? { type: kind } : {}) }
        return shiftRoom(room, ox, oz)
      })
    const byId = (id: string) => rooms.find((r) => r.id === id)
    if (yard) driveway = byId(yard.id)
    const items: Item[] = []
    const level = { id: 'gen', name: '', rooms, items }
    const put = (it: Item | null, only = false) => {
      if (it) items.push(it)
      if (it && only) keep.add(it.id)
    }
    // The front door first: a contact or a lock of the hall is the one of this door
    if (s === ground) put({ id: uid('it'), kind: 'door', x: plan.door + ox, z: oz - APERTURE_INSET, rot: Math.PI, hinge: 'right' })
    if (plan.stairs) {
      const at = { x: plan.stairs.x + ox, z: plan.stairs.z + oz }
      const up = order.some((o) => o.elevation === s.elevation + 1)
      put({ id: uid('it'), kind: 'stairs', ...at, rot: plan.stairs.rot, variant: plan.stairs.variant, ...U_SIZE }, !up)
    }
    for (const [deck, into] of plan.decks) {
      const [room, out] = [byId(into), byId(deck)]
      const wall = room && out && sharedWalls(room, out)[0]
      if (!wall) continue
      const long = wall.hi - wall.lo
      const len = Math.min(2.4, Math.floor((long - 0.6) * 20) / 20)
      put({ ...doorAt(wall.part, wall.side, long > 4.5 ? wall.hi - 0.5 - len / 2 : (wall.lo + wall.hi) / 2), variant: 'sliding', len })
    }
    // Wide passages between rooms that belong together, the widest first: along the windows where they are side by side
    const passages = plan.joined.flatMap(([a, c]) => {
      const [room, other] = [byId(a), byId(c)]
      const wall = room && other && sharedWalls(room, other)[0]
      if (!wall) return []
      const beside = wall.side === 'left' || wall.side === 'right'
      const len = Math.min(beside ? 2.2 : 3, Math.floor((wall.hi - wall.lo - 0.8) * 20) / 20)
      return [{ ...doorAt(wall.part, wall.side, beside ? wall.hi - 0.35 - len / 2 : (wall.lo + wall.hi) / 2), variant: 'opening', len, len2: OPENING_FULL_H }]
    })
    for (const it of passages.sort((a, c) => c.len - a.len)) if (checkItem(level, it).ok) put(it)
    for (const [from, to] of plan.doors) {
      const [room, other] = [byId(to), byId(from)]
      const wall = room && other && sharedWalls(room, other).find((w) => w.side === 'left')
      if (wall) put(doorOn(level, wall, several ? wall.lo + 0.75 : (wall.lo + wall.hi) / 2))
    }
    items.push(...connectRooms(level, [hall.id, ...(entry ? [entry.id] : [])]))
    // The way to the first step stays free of furniture
    if (plan.stairs) put({ id: uid('it'), kind: 'door', variant: 'opening', len: 1.8, x: plan.stairs.x + ox - 0.15, z: plan.stairs.z + oz - U_SIZE.len2 / 2 - 0.5 + APERTURE_INSET, rot: 0 }, true)
    for (const id of [hall.id, entry?.id]) if (id) halls.add(id)
    return { id: uid('lvl'), name: s.name, elevation: s.elevation, rooms, items }
  })
  return { floors, types, keep, house: { halls, aside: new Set(plan.aside), driveway } }
}

/** A front door in an outer wall of the room, the front one first, rather toward the street than onto a terrace */
function frontDoorIn(room: Room, rooms: Room[]): Item | null {
  const first: Side[] = ['front', 'left', 'right', 'back']
  const [run] = outerRuns(room, rooms)
    .filter((r) => r.a1 - r.a0 >= STANDARD_DOOR_WALL_MIN)
    .sort((a, b) => Number(Boolean(a.neighbor)) - Number(Boolean(b.neighbor)) || first.indexOf(a.side) - first.indexOf(b.side))
  return run ? { id: uid('it'), kind: 'door', ...atRun(run, (run.a0 + run.a1) / 2, 'door') } : null
}

/** A small home: rooms in rows, all on one floor */
function layRows(typed: Typed[], withDoor: (area: HaArea) => boolean): Laid {
  // Shelf packing: the target row width comes from the total width.
  const sizeFor = (ty: Typed): [number, number] => (ty.type === 'bathroom' && isWc(ty.area.name) ? [1.8, 2.4] : SIZE[ty.type])
  const totalW = typed.reduce((s, ty) => s + sizeFor(ty)[0], 0)
  const rowsN = Math.max(1, Math.ceil(totalW / 14))
  const target = (totalW / rowsN) * 1.15
  const rows: Typed[][] = [[]]
  let acc = 0
  for (const [i, ty] of typed.entries()) {
    const w = sizeFor(ty)[0]
    // Outdoor spaces and the garage in rows of their own, in front of the house: a garden is deeper than a bathroom
    const outside = i > 0 && Boolean(ROOM_KIND[ty.type]) !== Boolean(ROOM_KIND[typed[i - 1].type])
    if ((outside || acc + w > target) && rows[rows.length - 1].length) {
      rows.push([])
      acc = 0
    }
    rows[rows.length - 1].push(ty)
    acc += w
  }

  const rooms: Room[] = []
  const types = new Map<string, RoomType>()
  const maxRowW = Math.max(...rows.map((r) => r.reduce((s, ty) => s + sizeFor(ty)[0], 0)))
  let z = 0
  for (const row of rows) {
    const rowW = row.reduce((s, ty) => s + sizeFor(ty)[0], 0)
    const stretch = Math.min(1.2, maxRowW / rowW)
    const depth = Math.max(...row.map((ty) => sizeFor(ty)[1]))
    let x = 0
    for (const ty of row) {
      const w = Math.round(sizeFor(ty)[0] * stretch * 4) / 4
      const room: Room = { id: uid('room'), name: ty.area.name, x, z, w, d: depth, floor: FLOOR[ty.type], areaId: ty.area.area_id, ...(ROOM_KIND[ty.type] ? { type: ROOM_KIND[ty.type] } : {}) }
      rooms.push(room)
      types.set(room.id, ty.type)
      x += w
    }
    z += depth
  }

  // Center the house on the origin.
  const b = rectBounds(rooms)
  const ox = Math.round(((b.minX + b.maxX) / 2) * 4) / 4
  const oz = Math.round((b.maxZ / 2) * 4) / 4
  for (const r of rooms) {
    r.x -= ox
    r.z -= oz
  }

  // One front door: in the hall (the one with a lock or a contact, if there are several), else in the living room
  const area = (r: Room) => typed.find((ty) => ty.area.area_id === r.areaId)!.area
  const entrances = rooms.filter((r) => types.get(r.id) === 'entrance').sort((p, q) => Number(withDoor(area(q))) - Number(withDoor(area(p))))
  let front: Item | null = null
  for (const r of [...entrances, ...rooms.filter((r) => ['living', 'kitchen', 'other'].includes(types.get(r.id)!))]) front ??= frontDoorIn(r, rooms)
  return { floors: [{ id: uid('lvl'), name: '', elevation: 0, rooms, items: front ? [front] : [] }], types, keep: new Set() }
}

/** Home Assistant without areas: the rooms of a small home. A device finds its own by the room in its name, else by its kind. */
const usualRooms = (): HaArea[] =>
  Object.entries({ living_room: t('Living room'), kitchen: t('Kitchen'), bedroom: t('Bedroom'), bathroom: t('Bathroom'), hallway: t('Hallway') }).map(([area_id, name]) => ({ area_id, name, icon: null }))

export function generateLayout(registry: HaRegistry, entities: Entities): GenerateResult {
  const areas = registry.areas.length ? registry.areas : usualRooms()
  const typed = areas
    .map((a): Typed => ({ area: a, type: roomType(a) }))
    .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type))
  // The lock or the contact of the front door tells which room it is in
  const withDoor = (a: HaArea) =>
    Object.values(entities).some(
      (e) =>
        registry.entityArea[e.entity_id] === a.area_id &&
        (domainOf(e.entity_id) === 'lock' || (domainOf(e.entity_id) === 'binary_sensor' && ['door', 'opening', 'lock'].includes(String(e.attributes.device_class)))),
    )

  // A house: several floors, many rooms, or anything outdoors. A flat of a few rooms needs no hall between them.
  const storeys = storeysOf(typed, registry.floors ?? [])
  const indoor = typed.filter((ty) => !ROOM_KIND[ty.type]).length
  const isHouse = storeys.length > 1 || indoor >= 7 || (indoor >= 2 && indoor < typed.length)
  const { floors, types, house, keep } = (isHouse && layHouse(storeys, withDoor)) || layRows(typed, withDoor)

  // Interior doors first (every room reachable; a house has them already), then the furniture templates, leaving the doorways free.
  for (const f of floors) {
    const { rooms, items } = f
    if (!house) items.push(...connectRooms({ id: 'gen', name: '', rooms, items }))
    for (const room of rooms) {
      if (room === house?.driveway) continue
      const type = types.get(room.id)!
      const hall = house?.halls.has(room.id)
      ctx = { room, rooms, house: Boolean(house), hall, aside: house?.aside.has(room.id), ground: f.elevation === 0, keep }
      const windows = () => f.elevation >= 0 && addWindows(type, room, rooms, items)
      // The narrow hall gets its windows before anything stands there
      if (hall) windows()
      template(type, room, items)
      if (!hall) windows()
    }
  }
  ctx = null

  const all = floors.flatMap((f) => f.rooms)
  const floorOf = new Map(floors.flatMap((f) => f.rooms.map((r) => [r.id, f] as const)))
  const everything = () => floors.flatMap((f) => f.items)
  const roomByArea = new Map(all.flatMap((r) => (r.areaId ? [[r.areaId, r] as const] : [])))
  const itemsIn = (room: Room) => floorOf.get(room.id)!.items.filter((i) => inRoom(room, i.x, i.z))
  // The room with the front door
  const front = floors.flatMap((f) => frontDoor(f.items, f.rooms)?.door ?? [])[0]
  const entry = front && all.find((r) => itemsIn(r).includes(front))
  const unplaced: string[] = []
  const skip = new Set(registry.skip)
  // Power strip item → common stem of its outlets (entity_id without the trailing number)
  const stripStem = new Map<string, string>()
  const stemOf = (id: string) => (registry.entityPart?.[id] && registry.entityDevice?.[id]) || id.replace(/[_-]?\d+$/, '')

  // What only sets a device up stays out, what goes to its item follows at the end
  const roles = rolesOf(registry, entities)
  const candidates = Object.values(entities)
    .filter((e) => !skip.has(e.entity_id) && DOMAIN_ORDER.includes(domainOf(e.entity_id)) && (roles.get(e.entity_id)?.as ?? 'thing') === 'thing')
    .sort((a, b) => DOMAIN_ORDER.indexOf(domainOf(a.entity_id)) - DOMAIN_ORDER.indexOf(domainOf(b.entity_id)))

  // The readings of one plant (soil, light, temperature) belong to one plant
  const pots = potsOf(candidates.filter((e) => domainOf(e.entity_id) === 'plant' || namedKind(e) === undefined), registry.entityDevice)
  const potted = new Map<string, Item>()
  // Whether a hob or a cooker is a device of its own
  const cookers = candidates.some((e) => (roles.get(e.entity_id)?.kind ?? kindFor(e, registry.entityModel?.[e.entity_id] ?? '')) === 'stove')
  // Doorbells outside beside the front door, and the room each has in Home Assistant
  const bells: { item: Item; own: Room }[] = []

  for (const e of candidates) {
    const model = registry.entityModel?.[e.entity_id] ?? ''
    const pot = pots.get(e.entity_id)
    const role = roles.get(e.entity_id)
    const known = pot ? 'plant' : (role?.kind ?? kindFor(e, model))
    if (!known) continue
    let kind: ItemKind = known
    const plant = pot && potted.get(pot)
    if (plant) {
      join(plant, e)
      continue
    }
    const name = (pot && plantName(friendlyName(e))) || role?.name || friendlyName(e)
    const lname = nameText(friendlyName(e))

    // One more entity of a machine that is in the plan already (same device): its door, its power
    const device = registry.entityDevice?.[e.entity_id]
    const mate = device ? everything().find((i) => joins(i, e, kind) && bindingsOf(i).some((id) => registry.entityDevice?.[id] === device)) : undefined
    if (mate) {
      join(mate, e)
      continue
    }
    // Room: the HA area first, else a room name in the entity name, else a sensible room for the kind.
    let room = roomByArea.get(registry.entityArea[e.entity_id] ?? '')
    if (!room) room = all.find((r) => lname.includes(foldName(r.name)))
    // The lock or the contact of the front door
    if (!room && kind === 'door' && FRONT_DOOR.test(lname)) room = entry
    // The usual rooms are named in the language of the app, the devices maybe in another one
    if (!room && !registry.areas.length) room = all.find((r) => types.get(r.id) === roomTypeOf(friendlyName(e)))
    if (!room && any(TV, /backlight/).test(lname)) room = all.find((r) => itemsIn(r).some((i) => i.kind === 'tv'))
    if (!room) room = homeOf(kind, all, types) ?? (kind === 'alarmPanel' ? all[0] : undefined)
    // The gate to the street is where the cars drive in
    if (house?.driveway && ['drivewayGate', 'barrier'].includes(kind)) room = house.driveway
    if (!room) {
      unplaced.push(e.entity_id)
      continue
    }
    // A doorbell hangs beside the front door, whatever room it has in Home Assistant; one behind the house stays there
    const own = room
    const entrance = kind === 'doorbell' && entry ? floorOf.get(entry.id)! : null
    const bell = entrance && besideFrontDoor(front, entrance)
    const atFront = bell && (!isOutdoor(own) || roomAt(entrance.rooms, bell.x, bell.z) === own) ? bell : null
    if (atFront) room = entry!
    const { rooms, items } = floorOf.get(room.id)!

    if (kind === 'plant' && isOutdoor(room)) kind = room.type === 'garden' ? 'flowerBed' : 'planter'
    // A lamp that only says it is one: outside it stands on the ground or hangs on the house
    if (isOutdoor(room) && ['pendant', 'ceilingLight', 'floorLamp'].includes(kind)) kind = room.type === 'garden' ? 'gardenLight' : 'wallLight'
    // In the garage and the utility room a batten, in the bathroom a flush light
    else if (kind === 'pendant' && (room.type === 'garage' || TECH_ROOM.test(foldName(room.name)))) kind = 'utilityLight'
    else if (kind === 'pendant' && types.get(room.id) === 'bathroom') kind = 'ceilingLight'

    const here = itemsIn(room)
    // Two doorbells with a camera each stay two: the picture of the second one would be lost
    const another = (i: Item) => kind === 'doorbell' && device && domainOf(e.entity_id) === 'camera' && bindingsOf(i).some((id) => domainOf(id) === 'camera' && (registry.entityDevice?.[id] ?? device) !== device)
    const same = [...here, ...bells.flatMap((b) => (b.own === own ? [b.item] : []))].find((i) => joins(i, e, kind) && !another(i))
    if (same) {
      join(same, e)
      continue
    }
    // A TV backlight is not a separate item but an extra entity of the TV and its backlight option.
    // A headboard light is not a separate wall light but the bed's headboard light (strip).
    const bedHere = here.find((i) => i.kind === 'bed')
    if (bedHere && ['light', 'switch'].includes(domainOf(e.entity_id)) && BED_HEADBOARD.test(lname)) {
      bedHere.extras = [...(bedHere.extras ?? []), e.entity_id]
      bedHere.led = 'strip'
      continue
    }
    // Numbered outlets with the same stem (switch.bed_outlet_1, _2) are outlets of the same power strip: one item.
    if (kind === 'powerStrip') {
      const strip = here.find((i) => i.kind === 'powerStrip' && stripStem.get(i.id) === stemOf(e.entity_id))
      if (strip) {
        strip.extras = [...(strip.extras ?? []), e.entity_id]
        continue
      }
    }
    // A diffuser's light is not a separate item but the diffuser's ring strip (extra entity + led 'strip').
    const diffHere = here.find((i) => i.kind === 'diffuser')
    if (diffHere && kind === 'diffuser' && domainOf(e.entity_id) === 'light' && diffHere.entityId !== e.entity_id) {
      diffHere.extras = [...(diffHere.extras ?? []), e.entity_id]
      diffHere.led = 'strip'
      continue
    }
    // Fan, switch and light of a ceiling fan in one item: the fan or switch is the main entity, the light is the light kit (led 'under')
    const fanHere = here.find((i) => i.kind === 'ceilingFan')
    if (fanHere && kind === 'ceilingFan' && fanHere.entityId !== e.entity_id) {
      Object.assign(fanHere, withBinding(fanHere, e.entity_id))
      if (domainOf(e.entity_id) === 'light') fanHere.led = 'under'
      continue
    }
    // It takes the place of the television nobody has bound, on the same unit
    const spareTv = kind === 'laserProjector' ? here.find((i) => i.kind === 'tv' && !i.entityId && !i.extras?.length) : undefined
    if (spareTv) {
      const out = (CATALOG.laserProjector.size[1] - CATALOG.tv.size[1]) / 2
      if (spareTv.variant === 'wall') delete spareTv.y
      delete spareTv.variant
      delete spareTv.led
      Object.assign(spareTv, { kind, entityId: e.entity_id, x: spareTv.x + Math.sin(spareTv.rot) * out, z: spareTv.z + Math.cos(spareTv.rot) * out })
      continue
    }
    const tvHere = here.find((i) => i.kind === 'tv')
    if (tvHere && domainOf(e.entity_id) === 'light' && (TV_BACKLIGHT.test(`${name} ${idName(e.entity_id)}`) || (kind === 'ledStrip' && TV.test(lname)))) {
      tvHere.extras = [...(tvHere.extras ?? []), e.entity_id]
      tvHere.led = 'back'
      continue
    }
    // An oven goes into the tall cabinet of the kitchen, else it is the one of the cooker, unless that is a device of its own
    if (kind === 'oven') {
      const column = here.find((i) => i.kind === 'tallCabinet' && !i.entityId) ?? (cookers ? undefined : here.find((i) => i.kind === 'stove' && !i.entityId))
      if (column) {
        Object.assign(column, { entityId: e.entity_id, name }, column.kind === 'tallCabinet' ? { variant: 'oven' } : {})
        continue
      }
    }
    // An LED strip of the kitchen is the one below the wall cabinets of its counter
    const worktop = kind === 'ledStrip' ? here.filter((i) => i.kind === 'kitchenCounter' && !i.entityId).sort((a, b) => (b.len ?? 2) - (a.len ?? 2))[0] : undefined
    if (worktop) {
      Object.assign(worktop, { entityId: e.entity_id, name, led: 'under' })
      continue
    }
    // The contact of a window and its shutter or curtain are one window
    if (kind === 'window') {
      const cover = domainOf(e.entity_id) === 'cover'
      const pair = here.find((i) => i.kind === 'window' && i.entityId && !bindingsOf(i).some((id) => (domainOf(id) === 'cover') === cover))
      if (pair) {
        Object.assign(pair, withBinding(pair, e.entity_id), cover ? extraFor(kind, e, model) : {})
        continue
      }
    }
    // The lock and the contact of a door too, when their names say it is the same one
    if (kind === 'door') {
      const lock = domainOf(e.entity_id) === 'lock'
      const pair = here.find((i) => i.kind === 'door' && i.entityId && !bindingsOf(i).some((id) => (domainOf(id) === 'lock') === lock) && sameDoor(i.name ?? '', name))
      if (pair) {
        join(pair, e)
        continue
      }
    }
    // Bind to an unbound template item of the same kind.
    // A contact on the terrace or in the garden is the one of the door that leads there.
    const outside = kind === 'door' && isOutdoor(room) ? items.filter((i) => i.kind === 'door' && doorSides(i, rooms).back === room) : []
    const spare = [...here, ...outside].find((i) => i.kind === kind && !i.entityId && !isWallOpening(i))
    if (spare) {
      Object.assign(spare, { entityId: e.entity_id, name }, kind === 'window' ? extraFor(kind, e, model) : {}, role?.extra)
      if (pot) potted.set(pot, spare)
      continue
    }
    if (SINGLETON.includes(kind) && here.some((i) => i.kind === kind)) {
      unplaced.push(e.entity_id)
      continue
    }

    const tv = here.find((i) => i.kind === 'tv')
    const cooker = here.find((i) => i.kind === 'stove') ?? here.find((i) => i.kind === 'kitchenIsland')
    let p: { x: number; z: number; rot: number }
    let y: number | undefined
    let len: number | undefined
    // HomePod: on the unit on the other side of the TV; without a TV on a nightstand; else a corner on the floor.
    const homepodAt = () => {
      if (tv) {
        const c = Math.cos(tv.rot)
        const s = Math.sin(tv.rot)
        const at = { x: tv.x - 0.86 * c + 0.02 * s, z: tv.z + 0.86 * s + 0.02 * c, rot: tv.rot }
        const top = surfaceAt(here, at.x, at.z)
        if (top) return { p: at, y: top.y }
      }
      const stand = here.find((i) => i.kind === 'nightstand' && !here.some((o) => o.y != null && Math.hypot(o.x - i.x, o.z - i.z) < 0.2))
      return stand ? { p: { x: stand.x, z: stand.z, rot: stand.rot }, y: surfaceAt(here, stand.x, stand.z)?.y } : null
    }
    const onTop = kind === 'deskCamera' ? ['desk', 'tvUnit', 'nightstand', 'dresser', 'shoeCabinet', 'coffeeTable'] : ON_SURFACE[kind]
    let hp = kind === 'homepod' ? homepodAt() : onTop ? surfaceSpot(here, kind, onTop as ItemKind[], (c) => checkItem({ id: 'gen', name: '', rooms, items }, c).ok) : null
    // Without furniture for it a remote control hangs at the wall like a switch
    if (kind === 'smartButton' && !hp) kind = 'wallSwitch'
    // Something for a table in a room with other tables than usual
    else if (!hp && DESK_ONLY.includes(kind) && !(kind === 'console' && tv)) hp = surfaceSpot(here, kind, Object.keys(SURFACE_Y) as ItemKind[], (c) => checkItem({ id: 'gen', name: '', rooms, items }, c).ok)
    if (kind === 'console' && tv) {
      p = { x: tv.x + 0.86, z: tv.z + 0.02, rot: tv.rot }
      y = 0.5
    } else if (hp) {
      p = hp.p
      y = hp.y
    } else if (atFront) {
      p = atFront
    } else if (kind === 'cookerHood' && cooker?.kind === 'kitchenIsland') {
      // Over a cooking island it hangs from the ceiling
      kind = 'rangeHood'
      p = { x: cooker.x, z: cooker.z, rot: cooker.rot }
    } else if (CEILING.includes(kind)) {
      // Ceiling: the middle of the room, the next one beside it (further for fans so the blades fit)
      const n = here.filter((i) => CEILING.includes(i.kind)).length
      const long = house?.halls.has(room.id) ? room.parts?.[0] : undefined
      const step = long ? Math.max(1.5, long.w / 6) : kind === 'ceilingFan' ? 1.2 : 0.9
      const { x, z, w, d } = long ?? room
      const at = (dx: number, dz: number) => ({ x: x + w / 2 + dx * step, z: z + d / 2 + dz * step, rot: 0 })
      const fits = (c: typeof p) => inRoom(room, c.x, c.z) && checkItem({ id: 'gen', name: '', rooms, items }, { kind, ...c, len: extraFor(kind, e, model).len }).ok
      p = [at(n, 0), ...[1, 2, 3].flatMap((k) => [at(k, 0), at(-k, 0), at(0, k), at(0, -k)])].find(fits) ?? at(n, 0)
    } else if (kind === 'window') {
      // One more window sensor than windows: another one, in an outer wall if there is any
      const it = windowSpot(room, rooms, items, { w: 1.2, h: 1.2, y: 0.9 }, SIDES)
      p = it ?? wallSlot(room, rooms, here, kind, WALL_PREF.window!)
    } else if (CATALOG[kind].wall) {
      // The technology of the house stands by the walk to the garage rather than next to the terrace
      const yard = floorOf.get(house?.driveway?.id ?? '') === floorOf.get(room.id) ? house?.driveway : undefined
      const grounds = !isOutdoor(room) ? [] : !yard ? [room] : ['heatPump', 'acOutdoor'].includes(kind) ? [yard, room] : [room, yard]
      p = grounds.reduce<typeof p | null>((at, r) => at ?? houseSlot(r, rooms, items, kind), null) ?? wallSlot(room, rooms, here, kind, WALL_PREF[kind] ?? ['left', 'right', 'back', 'front'])
    } else if (kind === 'drivewayGate' || kind === 'gate' || kind === 'barrier') {
      // At the front edge of the plot, where the street is
      p = { x: room.x + room.w / 2, z: room.z + room.d - 0.3, rot: 0 }
      len = kind === 'gate' ? undefined : Math.min(CATALOG[kind].size[0], Math.floor((room.w - 0.3) * 10) / 10)
    } else if (kind === 'car' && room.type === 'garage') {
      p = { x: room.x + room.w / 2, z: room.z + room.d - 2.6, rot: 0 }
    } else {
      const desk = here.find((i) => i.kind === 'desk')
      if (desk && (kind === 'vibrationSensor' || kind === 'deskLamp' || kind === 'monitor')) {
        p = { x: desk.x - 0.55, z: desk.z, rot: 0 }
        y = 0.75
      } else p = floorSlot(room, here, kind)
    }
    const it: Item = { id: uid('it'), kind, x: p.x, z: p.z, rot: p.rot, y, ...(len ? { len } : {}), entityId: e.entity_id, name, ...extraFor(kind, e, model), ...role?.extra }
    // Not a good place (in front of a door, on something else): the first free one in the room. Something large that fits
    // nowhere goes to the list of unplaced devices.
    if (y == null && !CEILING.includes(kind) && !checkItem({ id: 'gen', name: '', rooms, items }, it).ok) {
      const spot = freeSpot(room, rooms, items, it)
      // A second car stands before the garage
      const yard = !spot && kind === 'car' && house?.driveway && floorOf.get(house.driveway.id)
      const before = yard && freeSpot(house!.driveway!, yard.rooms, yard.items, it)
      if (before) {
        Object.assign(it, before)
        yard.items.push(it)
        continue
      }
      if (spot) Object.assign(it, spot)
      else if (LARGE(kind) || DESK_ONLY.includes(kind)) {
        unplaced.push(e.entity_id)
        continue
      }
    }
    it.name = modelName(kind, name, room.name, it.variant) ?? it.name
    if (kind === 'console' && it.variant) it.len = CONSOLE_LEN[it.variant]
    if (kind === 'powerStrip') {
      stripStem.set(it.id, stemOf(e.entity_id))
      it.name = CATALOG.powerStrip.label
    }
    if (pot) potted.set(pot, it)
    if (atFront) bells.push({ item: it, own })
    items.push(it)
  }

  for (const { rooms, items } of floors) {
    // A television nothing else reports about lights up with the box that feeds it
    for (const box of items) {
      if (box.kind !== 'streamingBox' || !box.entityId?.startsWith('media_player.')) continue
      const room = rooms.find((r) => inRoom(r, box.x, box.z))
      const tv = room && itemsIn(room).find((i) => i.kind === 'tv' && !i.entityId)
      if (tv) tv.entityId = box.entityId
    }
  }

  // The other entities of the devices: the movement a camera sees, what a plug uses, the charge of a lock
  for (const it of everything()) {
    const things = bindingsOf(it)
    for (const id of things.flatMap((thing) => partsOf(roles, thing))) if (bindingsOf(it).length < 8) Object.assign(it, withBinding(it, id))
  }

  // Power strips: outlets in number order (outlet 1 is the main entity), the smallest size (2-8) holding all bound outlets.
  const outletNo = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 99)
  for (const it of everything()) {
    if (it.kind !== 'powerStrip' || !it.entityId) continue
    const ids = [it.entityId, ...(it.extras ?? [])].sort((a, b) => outletNo(a) - outletNo(b))
    const sockets = ids.filter(isSocketEntity).length
    const n = STRIP_SIZES.find((k) => k >= sockets) ?? STRIP_SIZES[STRIP_SIZES.length - 1]
    Object.assign(it, { entityId: ids[0], extras: ids.slice(1), variant: String(n), len: stripWidth(n) })
  }

  // Bind the temperature and humidity sensors of the same area to an AC/boiler as extras (shown on the card and in the room value).
  for (const { rooms, it } of floors.flatMap((f) => f.items.map((it) => ({ rooms: f.rooms, it })))) {
    if (!it.entityId || domainOf(it.entityId) !== 'climate') continue
    const room = rooms.find((r) => inRoom(r, it.x, it.z))
    if (!room?.areaId) continue
    const have = it.extras ?? []
    // Not what a fridge or a plant measures
    const taken = new Set(everything().flatMap((i) => (i.kind === 'tempSensor' ? [] : bindingsOf(i))))
    const extras = Object.values(entities)
      .filter((e) => !taken.has(e.entity_id) && domainOf(e.entity_id) === 'sensor' && ['temperature', 'humidity'].includes(String(e.attributes.device_class)))
      .filter((e) => registry.entityArea[e.entity_id] === room.areaId && !skip.has(e.entity_id) && roles.get(e.entity_id)?.as !== 'setting')
      .map((e) => e.entity_id)
      .slice(0, 3)
    if (extras.length) it.extras = [...have, ...extras]
  }

  // The usual rooms stand for no area
  if (!registry.areas.length) for (const r of all) r.areaId = null
  const levels = [...floors]
    .sort((a, b) => a.elevation - b.elevation)
    .map(({ id, name, elevation, rooms, items }) => ({ id, name, ...(floors.length > 1 ? { elevation } : {}), rooms, items: items.filter((i) => !keep.has(i.id)) }))
  return { layout: { version: 1, levels }, unplaced }
}
