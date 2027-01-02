import { deviceClass, domainOf, friendlyName } from '@/ha/derive'
import { idName } from '@/ha/names'
import type { HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { bindingsOf } from './bindings'
import { plainName, thingText } from './doors'
import { HOOD } from './kitchen'
import type { Item, ItemKind } from './types'

/*
 * Devices recognized by their name (automatic plan and the list of unbound devices, generate.ts > kindFor asks here first):
 * a heat pump, a washing machine's door contact, a parcel box... Each row: the kind, the words that name it, the domains
 * they count for and, for sensors, the device classes. The first matching row wins, so special names stand before general
 * ones ("dishwasher" before "washer").
 *
 * The words are data, not UI text: Turkish, English, German, Spanish, French, Italian, Dutch, Polish, Portuguese,
 * Slovenian, Russian, Japanese, Korean, Chinese, Hindi. They are matched against doors.ts > plainName: lower case, Latin
 * letters without accents, spaces for underscores; so write them without accents.
 */

interface Named {
  kind: ItemKind
  words: RegExp
  /** Domains the words count for; a sensor only with one of its classes (when given) */
  domains: string[]
  classes?: string[]
  /** Not when the name has one of these words too */
  not?: RegExp
  /** Other sensors of this name belong to the machine too, but the plan has no use for them (its water, its program counter) */
  owns?: true
}

const CONTACT = ['door', 'opening', 'window']
/** Sensors a machine is bound to: its door, whether it runs, what it draws, how warm it is, what it is doing */
const MACHINE = [...CONTACT, 'running', 'power', 'problem', 'temperature', 'enum']
const HEAT = ['temperature', 'power', 'heat', 'running']

export const FLOOR_HEATING =
  /yerden isit|underfloor|floor ?heat|fussboden ?heiz|fussbodenheiz|suelo radiante|plancher chauffant|riscaldamento a pavimento|vloerverwarming|ogrzewanie podlogow|podlogowk|piso radiante|piso aquecido|talno (gretje|ogrev)|teplyj pol|т[её]плы[йи] пол|床暖房|바닥 ?난방|地暖|अंडरफ्लोर/
const HEAT_PUMP = /isi pompasi|heat ?pump|w(a|ae)rmepumpe|bomba de calor|aerotermia|pompe a chaleur|\bpac\b|pompa di calore|warmtepomp|pompa ciepla|toplotn[aeo] crpalk|тепловой насос|ヒートポンプ|エコキュート|히트 ?펌프|热泵|हीट पंप/
const GATE_WORDS = /bahce kapi|kapi motoru|driveway|\bgate\b|einfahrt|hoftor|schiebetor|\btor\b|porton|cancela\b|portail|cancello|\bpoort\b|\bbrama\b|portao|dvoriscn[aeo] vrata|drsna vrata|vrata (na )?dvorisc|ворота|ゲート|門扉|대문|大门|गेट|फाटक/

/** A place for a car: its sensor tells whether one stands there, or how far away it still is */
const PARKED =
  /park ?(sensor|yeri|mesafe)|parking ?(sensor|spot|space|bay|lot|distance|occup)|garage ?bay|\bcar (present|parked|in garage)|parkplatz|stellplatz|einparkhilfe|plaza de (aparcamiento|garaje|parking)|sensor de (aparcamiento|estacionamiento|estacionamento)|place de (parking|stationnement)|capteur de stationnement|posto auto|sensore di parcheggio|parkeerplaats|parkeersensor|miejsce (parkingowe|postojowe)|czujnik parkowania|vaga de (garagem|estacionamento)|parkirn[aeio]+ (mest|senzor)|парковочн|парковк|駐車|주차|车位|停车|पार्किंग/

/** Rows in the order they are tried */
const NAMED: Named[] = [
  { kind: 'parkingSensor', words: PARKED, domains: ['sensor', 'binary_sensor'], classes: ['occupancy', 'presence', 'distance'] },
  // Appliances: their door contact is no door of the house, their thermometer no room sensor
  { kind: 'dishwasher', words: /bulasik|dish ?washer|geschirrspul|geschirrspuel|spulmaschine|spuelmaschine|lavavajillas|lavaplatos|lave[- ]?vaisselle|laver la vaisselle|lavastoviglie|vaatwas|zmywark|lava[- ]?lou?i?ca|pomivaln|посудомо|食洗機|食器洗|식기 ?세척기|洗碗机|डिशवॉशर/, domains: ['sensor', 'binary_sensor'], classes: MACHINE, owns: true },
  { kind: 'dryer', words: /kurutma mak|\bdryer\b|trockner|secadora|seche[- ]?linge|asciugatrice|\bdroger\b|droogtrommel|suszarka (bebn|do pran)|susiln|сушильн|乾燥機|건조기|烘干机|ड्रायर/, domains: ['sensor', 'binary_sensor'], classes: MACHINE, owns: true },
  { kind: 'washer', words: /camasir|\bwasher\b|washing|waschmaschine|lavadora|lave[- ]?linge|machine a laver|lavatrice|wasmachine|pralka|pralni|maquina de lavar(?! lou)|lavar roupa|стиральн|洗濯機|세탁기|洗衣机|वॉशिंग मशीन/, domains: ['sensor', 'binary_sensor'], classes: MACHINE, owns: true },
  { kind: 'wineFridge', words: /sarap dolab|wine ?(fridge|cooler|cabinet)|weinkuhl|weinklima|vinoteca|cave a vin|cantinetta|wijnkoel|chlodziark. do win|winiark|adega climat|vinsk[aei] (hladiln|vitrin|omar)|винн(ый|ого|ом)|वाइन|ワインセラー|와인 ?냉장고|酒柜/, domains: ['sensor', 'binary_sensor', 'switch', 'light', 'climate'], classes: MACHINE, owns: true },
  { kind: 'freezer', words: /\bdondurucu|deep freez|chest freezer|gefriertruhe|gefrierschrank|congelador|congelateur|congelatore|vriezer|vriesk[ai]st|zamrazark|freezer|zamrzoval|skrinj[ao] (za )?zmrz|морозил|冷凍庫|냉동고|冰柜|फ\u093c?्रीज\u093c?र/, domains: ['sensor', 'binary_sensor', 'switch', 'climate'], classes: MACHINE, not: /fridge|refrigerat|kuhlschrank|kuehlschrank|hladiln/, owns: true },
  { kind: 'fridge', words: /buzdolab|fridge|refrigera[dt]|kuhlschrank|kuehlschrank|nevera|heladera|frigorif|frigider|\bfrigo\b|koelkast|lodowk|geladeira|hladilnik|холодильник|冷蔵庫|냉장고|冰箱|रेफ\u093c?्रिजरेटर|फ\u093c?्रिज/, domains: ['sensor', 'binary_sensor', 'switch', 'climate'], classes: MACHINE, owns: true },
  { kind: 'oven', words: /\bfirin|\b(inbouw|bak)?oven\b|backofen|\bhorno\b|\bfour\b|\bforno\b|piekarnik|pecic[ae]|духовк|オーブン|오븐|烤箱|ओवन/, domains: ['sensor', 'binary_sensor', 'climate'], classes: MACHINE, not: /micro|mikro|pizza|микро|пицц|電子レンジ|ピザ|전자레인지|피자|披萨|पिज/, owns: true },
  { kind: 'cookerHood', words: HOOD, domains: ['fan', 'switch', 'light'] },
  { kind: 'stove', words: /\bocak|\bocag|\bstove\b|\bhob\b|cook ?top|kochfeld|\bherd\b|vitroceramic|placa (de )?(la )?(induccion|cocina|isla)|plaque de (cuisson|l.ilot)|table de cuisson|cuisiniere|piano cottura|kookplaat|fornuis|plyt[aye] (indukcyjn|grzewcz|gazow|na wysp)|kuchenk[aeiy]|fogao|stedilnik|kuhaln[aeo] plosc|kuhalisc|варочн|плит[аыеу](?![а-яё])|コンロ|인덕션|쿡탑|(가스|전기) ?레인지|电磁炉|灶|चूल्ह|कुकटॉप/, domains: ['switch', 'sensor', 'binary_sensor'], classes: MACHINE, not: /wood|pellet|holz|pelet|mi[ck]ro/, owns: true },
  { kind: 'multicooker', words: /pilav pisir|rice cooker|multi ?cooker|slow cooker|instant pot|reiskocher|arrocera|cuiseur|robot de cocina|thermomix|cookeo|rijstkoker|multicooker|wolnowar|panela eletrica|panela de pressao|kuhalnik (riza|za riz)|vecnamenski kuhaln|multipraktik|multikocher|olla (multi|program|expres|a presion|lenta)|pisirici|мультивар|炊飯器|圧力鍋|밥솥|멀티 ?쿠커|电饭煲|राइस कुकर|मल्टीकुकर/, domains: ['switch', 'sensor'], classes: MACHINE, owns: true },
  { kind: 'toaster', words: /ekmek kizart|tost makin|toaster|tostador|grille[- ]?pain|tostapane|broodrooster|toster|torradeira|opekac|opekalnik|тостер|トースター|토스터|烤面包机|टोस्टर/, domains: ['switch'] },
  { kind: 'standMixer', words: /kitchen ?aid|hamur (yogur|makin)|stand mi[xk]s?er|kuchenmaschine|kuechenmaschine|batidora de pie|amasador|robot patissier|impastatrice|planetaria|keukenmachine|robot planetarny|batedeira|kuhinjski robot|планетарн|тестомес|スタンドミキサー|스탠드 ?믹서|厨师机|स्टैंड मिक्सर/, domains: ['switch', 'sensor'], classes: MACHINE },
  { kind: 'ironingBoard', words: /\butu\b|\biron(ing)?\b|bugeleisen|buegeleisen|plancha de ropa|fer a repasser|ferro da stiro|strijkijzer|zelazko|ferro de (passar|engomar)|likalnik|утюг|アイロン|다리미|熨斗|इस्त्री/, domains: ['switch', 'sensor'], classes: MACHINE },

  // Heating, air
  { kind: 'heatPump', words: HEAT_PUMP, domains: ['climate', 'water_heater', 'switch', 'sensor', 'binary_sensor'], classes: HEAT, not: /pool|havuz|piscin|zwembad|basen|bazen/, owns: true },
  { kind: 'infraredPanel', words: /kizilotesi|infrared (heat|panel)|ir (panel|heater)|infrarot ?(heiz|panel)|infrarrojo|infrarouge|infrarosso|infrarood|podczerwie|infravermelh|infrardec|\bir panel|инфракрасн|赤外線ヒーター|遠赤外線|적외선|红外|इन्फ्रारेड/, domains: ['climate', 'switch'] },
  { kind: 'manifold', words: /kollektor|manifold|heizkreis|heating circuit|heating zone|colector de calef|collecteur|collettore|verdeler|rozdzielacz|coletor de aquec|razdelilnik|ogrevaln[iae] krog|коллектор|контур отопления|暖房回路|난방 ?분배기|分集水器/, domains: ['climate', 'valve', 'switch', 'binary_sensor'] },
  { kind: 'ceilingAc', words: /kaset tipi|cassette|deckenkassette|cassetta|kasetonow|stropna klima|kasetna klima|кассетн|天井カセット|천장형 ?에어컨|천장형|天花机/, domains: ['climate'] },
  { kind: 'ventilation', words: /havalandirma|\bhrv\b|\berv\b|heat recovery|\bventilation\b|luftung|lueftung|recuperador|ventilacion|\bvmc\b|double flux|ventilazione|recuperatore|\bwtw\b|warmteterug|mechanische ventilatie|rekuperat|recuperador de calor|prezracev|рекуперат|вентустановк|приточн|換気システム|24時間換気|환기|新风|वेंटिलेशन/, domains: ['fan', 'climate', 'switch'] },
  { kind: 'exhaustFan', words: /extractor|exhaust|bathroom fan|badl(u|ue)fter|abluft|extracteur|aspiratore|badkamervent|toiletvent|wentylator lazienk|exaustor|vytjazk|odvodni ventilator|ventilator (v )?(kopalnic|wc)|вытяжн|換気扇|환풍기|排气扇|एग्जॉस्ट/, domains: ['fan', 'switch'] },
  { kind: 'portableAc', words: /portatif klima|portable a(ir|c)|mobile klima|aire portatil|clim(atiseur)? mobile|condizionatore portatile|mobiele airco|klimatyzator przenosny|ar condicionado portatil|prenosna klima|мобильный кондиционер|スポットクーラー|이동식 ?에어컨|移动空调/, domains: ['climate', 'switch', 'fan'] },
  { kind: 'woodStove', words: /odun sobasi|pelet|wood ?stove|pellet|kaminofen|holzofen|estufa de (lena|pellet)|poele|stufa a (legna|pellet)|houtkachel|pelletkachel|koza\b|piec na (drewno|pellet)|salamandra|lesna pec|pec na (drva|pelete)|kaminska pec|дровяная печь|пеллетн|ペレットストーブ|薪ストーブ|벽난로 ?난로|柴火炉/, domains: ['climate', 'switch', 'sensor'], classes: HEAT },
  { kind: 'woodStove', words: /\bstove\b/, domains: ['climate'] },
  { kind: 'bufferTank', words: /isi depos|akumulasyon tank|buffer ?tank|buffer (top|bottom|upper|lower)|puffer|warmwasserspeicher|schichtspeicher|deposito de inercia|acumulador (de )?(calor|acs)|ballon tampon|ballon solaire|accumulo termico|buffervat|zasobnik|\bbufor|zalogovnik|hranilnik topl|bojler (zgoraj|spodaj)|буферн|теплоаккумул|貯湯|蓄熱|축열|저탕|蓄热/, domains: ['sensor', 'water_heater', 'climate', 'switch'], classes: ['temperature', 'energy_storage'] },
  { kind: 'patioHeater', words: /teras isit|patio heater|terrassenheiz|heizstrahler|estufa de exterior|calefactor de terraza|chauffage de terrasse|parasol chauffant|riscaldatore da esterno|fungo riscald|terrasverwarmer|parasol grzewczy|aquecedor de (patio|exterior)|grelnik (za )?teras|уличный обогрев|パラソルヒーター|屋外ヒーター|테라스 ?히터|户外取暖/, domains: ['switch', 'climate'] },
  { kind: 'sauna', words: /sauna|savna|сауна|баня|サウナ|사우나|桑拿|सौना/, domains: ['climate', 'switch', 'sensor', 'light', 'binary_sensor'], classes: HEAT },

  // Water, energy, network
  { kind: 'rainBarrel', words: /yagmur (suyu|varil|depo)|rain ?(barrel|water|tank)|regentonne|regenwasser|zisterne|agua de lluvia|aljibe|eau de pluie|recuperateur d'eau|acqua piovana|cisterna|regenton|regenwater|deszczowk|agua da chuva|dezevnic|cistern|дождев|雨水|빗물/, domains: ['sensor'] },
  { kind: 'well', words: /\bkuyu\b|\bwell (water|level|depth|temp)|water ?well|brunnen(pegel|stand|tiefe)|\bpozo\b|\bpuits\b|\bpozzo\b|waterput|studnia|\bpoco\b|vodnjak|скважин|колодец|井戸|우물|水井|कुआं/, domains: ['sensor'] },
  { kind: 'waterPump', words: /sirkulasyon pomp|circulat(ion|ing|or) pump|umwalzpumpe|umwaelzpumpe|zirkulationspumpe|bomba (de )?(circulacion|circulacao|circuladora|recirculacion)|circulateur|pompa di (ri)?circol|circulatiepomp|pompa (obiegow|cyrkulacyj)|(obtocn|cirkulacijsk)[a-z]* crpalk|циркуляцион|循環ポンプ|순환 ?펌프|循环泵/, domains: ['switch', 'binary_sensor', 'sensor'], classes: ['power', 'running'], not: /pool|havuz|piscin|zwembad|basen|bazen|бассейн/ },
  { kind: 'waterPump', words: /su pompasi|hidrofor|water ?pump|well ?pump|sump ?pump|hauswasserwerk|wasserpumpe|brunnenpumpe|tauchpumpe|bomba (de agua|sumergible)|pompe (a eau|de puits|de relevage)|pompa (dell acqua|di pozzo|sommersa)|autoclave|waterpomp|dompelpomp|pompa (wody|glebinowa)|hydrofor|bomba de agua|vodna crpalka|crpalka (za )?(vod|vodnjak)|hidro ?pak|насос|給水ポンプ|井戸ポンプ|물 ?펌프|水泵|वाटर पंप/, domains: ['switch', 'binary_sensor', 'sensor'], classes: ['power', 'running', 'pressure'], not: /pool|havuz|piscin|zwembad|basen|bazen|heat|warme|calor|chaleur|ciepla|toplotn|теплов|бассейн/ },
  { kind: 'waterSoftener', words: /su yumusat|softener|enthart|enthaert|descalcificador|adoucisseur|addolcitore|waterontharder|zmiekczacz|amaciador|abrandador|mehcal|умягчител|軟水|연수기|软水|सॉफ्टनर/, domains: ['sensor', 'switch', 'binary_sensor'] },
  { kind: 'flowMeter', words: /./, domains: ['sensor'], classes: ['water', 'gas', 'volume_flow_rate'], not: /cost|price|today|yesterday|daily|monthly|weekly|yearly|(this|current) (day|week|month|year)|preis|kosten|heute|gestern|precio|coste|prix|cout|costo|prezzo|koszt|cena|strosek|danes|vceraj|mesec|teden|leto|last (day|week|month)|rain|yagmur|niederschlag|padavin|ha 7d|bottle|cup|toilet|irrigation|zone/ },
  { kind: 'homeBattery', words: /ev bataryasi|ev aku|powerwall|home battery|house battery|(haus|heim|solar|strom)speicher|hausbatterie|batteriespeicher|bateria (domestica|solar|de casa)|batterie (domestique|solaire|maison)|batteria (domestica|casa|fotovolt|solare)|thuisbatterij|magazyn energii|hisn[aei] bateri|baterijski hranilnik|hranilnik elek|pylontech|luna ?2000|byd battery|encharge|накопител|домашн.. батаре|蓄電池|가정용 ?배터리|储能|होम बैटरी/, domains: ['sensor', 'switch', 'binary_sensor'], classes: ['battery', 'power', 'energy_storage', 'battery_charging', ''] },
  { kind: 'powerMeter', words: /sebeke|\bgrid\b|\bmains\b|main power|house power|total power|home power|smart ?meter|energy meter|\bp1 meter\b|\bdsmr\b|shelly ?(pro )?3 ?em|stromzahler|stromzaehler|netzbezug|hausanschluss|hausverbrauch|contador (electrico|de luz)|consumo (total|casa)|\blinky\b|compteur|soutirage|contatore|prelievo|slimme meter|elektriciteitsmeter|licznik (energii|pradu)|pobor mocy|contador de energia|medidor|elektricn[iae] stevec|stevec elek|poraba (hise|skupna)|skupna (poraba|moc)|omrezj|электросч[её]тчик|потребление дома|電力計|スマートメーター|전력량계|총 ?전력|总功率|电表|बिजली मीटर/, domains: ['sensor'], classes: ['power'] },
  { kind: 'fuseBox', words: /sigorta|\bbreaker\b|fuse ?box|sicherung|fi schalter|cuadro electrico|disyuntor|disjoncteur|tableau electrique|quadro elettrico|interruttore generale|meterkast|groepenkast|bezpiecznik|rozdzielnia|disjuntor|quadro eletrico|varovalk|elektro ?omar|razdelilna omar|электрощит|автомат защиты|分電盤|ブレーカー|차단기|분전반|配电箱|断路器|ब्रेकर/, domains: ['switch', 'binary_sensor'], classes: CONTACT },
  { kind: 'solarInverter', words: /invert[eo]r durum|inverter (status|state|temperature)|wechselrichter (status|temperatur)|(estado|temperatura) (del )?inversor|onduleur|stato inverter|omvormer status|status falownika|(stanje|temperatura) razsmernik|razsmernik/, domains: ['sensor'], classes: ['temperature', 'enum', ''] },
  { kind: 'ups', words: /kesintisiz guc|\bups\b|\bapc\b|\bnut ups\b|\busv\b|\bsai\b|onduleur usb|gruppo di continuita|noodstroom|zasilacz awaryjny|\bnobreak\b|brezprekinit|источник бесперебойн|ИБП|無停電電源|무정전|不间断电源/, domains: ['sensor', 'binary_sensor'], classes: ['battery', 'power', 'enum', 'problem', 'connectivity'] },
  { kind: 'accessPoint', words: /access ?point|\b(unifi|omada|wifi|wlan|mesh) (ap|point)\b|\bu6 (lite|pro|lr|mesh|plus|iw)|\bu7 (pro|lite)|\beap ?\d{3}|punto de acceso|point d acces|punto di accesso|toegangspunt|punkt dostepowy|ponto de acesso|dostopna tocka|точка доступа|アクセスポイント|액세스 ?포인트|无线ap|एक्सेस पॉइंट/, domains: ['device_tracker', 'binary_sensor'], classes: ['connectivity', ''] },
  { kind: 'serverRack', words: /sunucu (kabin|dolab)|(server|network|patch) ?(rack|cabinet)|\brack (server|cabinet)|homelab|serverschrank|armoire serveur|armadio rack|serverkast|szafa rack|strezniska omara|серверн|サーバーラック|서버 ?랙|机柜/, domains: ['switch', 'binary_sensor', 'sensor'], classes: ['power', 'connectivity', ''] },
  { kind: 'smartHub', words: /zigbee (coordinator|stick|bridge|gateway|hub)|\b(hue|tradfri|dirigera|homey|smart ?things|aqara|tuya|switchbot) (bridge|gateway|hub|base)\b|\bsky ?connect\b|\bconbee\b/, domains: ['binary_sensor'], classes: ['connectivity', ''] },

  // The way in
  { kind: 'parcelBox', words: /kargo (kutu|dolab)|parcel ?(box|locker)|package ?box|delivery box|paketbox|paketkasten|buzon de paquetes|boite a colis|box (per )?pacchi|pakketbox|pakketbrievenbus|paczkomat|skrzynka na paczki|caixa de encomendas|paketnik|paketomat|(omarica|skrinjica) za pakete|посылк|почтомат|宅配ボックス|택배함|快递(柜|箱)|पार्सल/, domains: ['lock', 'binary_sensor', 'sensor', 'cover'] },
  { kind: 'mailbox', words: /posta kutusu|mail ?box|letter ?box|post ?box|briefkasten|buzon|boite aux lettres|cassetta (delle lettere|postale)|brievenbus|skrzynka (na listy|pocztowa)|caixa de correio|postni nabiralnik|nabiralnik|почтовый ящик|郵便受け|ポスト|우편함|信箱|邮箱|डाक/, domains: ['binary_sensor', 'sensor'] },
  { kind: 'petDoor', words: /kedi kapisi|kopek kapisi|(pet|cat|dog) ?(door|flap)|katzenklappe|hundeklappe|gatera|puerta para (gatos|perros)|chatiere|gattaiola|kattenluik|klapka dla (kota|psa)|porta para (gatos|caes)|macja loputa|vrata za (macko|psa)|дверца для (кошк|собак)|ペットドア|펫 ?도어|宠物门/, domains: ['lock', 'binary_sensor'] },
  { kind: 'litterBox', words: /kedi (kumu|tuvalet)|litter ?(box|robot)|katzen(klo|toilette)|arenero|litiere|lettiera|kattenbak|kuweta dla kota|caixa de areia|macj[ei] (stranisc|wc)|кошачий туалет|猫トイレ|고양이 ?화장실|猫砂盆/, domains: ['sensor', 'switch', 'binary_sensor'], classes: ['enum', 'weight', 'problem', ''] },
  { kind: 'chickenCoop', words: /kumes|chicken ?(coop|door)|\bcoop\b|huhner|huehner|gallinero|poulailler|pollaio|kippenhok|kurnik|galinheiro|kokosnjak|kurnik|курятник|鶏小屋|닭장|鸡舍/, domains: ['cover', 'binary_sensor', 'switch'] },
  { kind: 'greenhouse', words: /\bsera\b|greenhouse|gewachshaus|gewaechshaus|invernadero|\bserre\b|\bserra\b|broeikas|\bkas\b|szklarnia|estufa de plantas|rastlinjak|steklenjak|теплиц|温室|온실|ग्रीनहाउस/, domains: ['sensor', 'cover', 'switch', 'binary_sensor'], classes: ['temperature', 'humidity', 'door', 'window', 'opening', 'moisture', ''] },
  { kind: 'gardenShed', words: /bahce kulube|garden ?shed|tool ?shed|\bshed\b|gartenhaus|geratehaus|geraetehaus|cobertizo|abri de jardin|casetta (da giardino|attrezzi)|tuinhuis|schuur|domek (ogrodowy|narzedziowy)|barraca de jardim|vrtna (uta|hisica|lopa)|orodjarn|садовый домик|сарай|物置|창고|工具房/, domains: ['binary_sensor', 'lock'] },
  { kind: 'safe', words: /celik kasa|\bsafe\b(?! ?mode)|\btresor\b|caja fuerte|coffre fort|cassaforte|\bkluis\b|\bsejf\b|\bcofre\b|\bsef\b|trezor|сейф|金庫|금고|保险箱|तिजोरी/, domains: ['lock', 'binary_sensor'] },
  { kind: 'barrier', words: /bariyer|\bbarrier\b|schranke|\bbarrera\b|\bbarriere\b|\bbarriera\b|slagboom|szlaban|cancela automatica|zapornic|шлагбаум|차단봉|道闸|बैरियर/, domains: ['cover', 'switch', 'binary_sensor'] },
  { kind: 'gate', words: /garden ?gate|gartentor|gartentur|gartentuer|puerta del jardin|portillon|cancelletto|tuinpoort|furtka|portao do jardim|vrtna vrata|калитка|庭の門|정원 ?문/, domains: ['cover', 'binary_sensor', 'lock', 'switch'] },
  { kind: 'drivewayGate', words: GATE_WORDS, domains: ['cover'], not: /garaj|garage|garaje|garaz|гараж|車庫|차고|车库/ },
  { kind: 'intercom', words: /diafon|interkom|\bintercom\b|sprechanlage|videoportero|portero automatico|interphone|visiophone|citofon|videocitofon|deurintercom|domofon|wideodomofon|interfone|videoporteiro|домофон|인터폰|对讲/, domains: ['event', 'binary_sensor', 'button', 'switch'] },
  { kind: 'keypad', words: /tus takimi|\bkeypad\b|codeschloss|tastenfeld|teclado|\bclavier\b|tastierino|codeklavier|klawiatur|tipkovnic|кодовая панель|キーパッド|키패드|密码键盘/, domains: ['event'] },
  { kind: 'chime', words: /\bchime\b|\bgong\b|\bcarillon\b|\bzvoncek\b|チャイム/, domains: ['siren', 'switch'] },

  // Garden
  { kind: 'windTurbine', words: /ruzgar (turbin|gul)|wind ?(turbine|generator)|windrad|windkraft|aerogenerador|eolienne|turbina eolica|generatore eolico|windmolen|windturbine|turbina wiatrowa|vetrn(a|ic)|ветрогенератор|風力|풍력|风力|पवन/, domains: ['sensor', 'switch', 'binary_sensor'], classes: ['power', 'energy', 'running', ''] },
  { kind: 'pizzaOven', words: /pizza|krusn[ae] pec|horno de lena|four a bois|forno a legna|steinofen|пицц|ピザ|피자|披萨|पिज/, domains: ['switch', 'climate', 'sensor'], classes: HEAT },
  { kind: 'beehive', words: /\bkovan\b|\bari\b|bee ?hive|\bhive (weight|temp|hum)|bienen|\bbeute\b|colmena|\bruche\b|alveare|\barnia\b|bijenkorf|\bul\b.*pszcz|pszczol|colmeia|cebel|\bpanj\b|улей|пчел|養蜂|蜂箱|벌통|मधुमक्खी/, domains: ['sensor', 'binary_sensor'] },
  { kind: 'satelliteDish', words: /starlink|uydu|canak anten|satellit|satellite|parabol|antena (satelit|parabolic)|schotel(antenne)?|satelitarn|satelitsk[aei]|спутник|тарелка|衛星|위성|卫星/, domains: ['binary_sensor', 'device_tracker'], classes: ['connectivity', 'problem', ''] },
  { kind: 'hoseReel', words: /hortum|hose ?reel|garden hose|schlauch(trommel|box)|manguera|enrouleur|avvolgitubo|tuinslang|haspel|waz ogrodowy|mangueira|\bcev (za )?zaliv|navijalec cevi|шланг|ホースリール|호스 ?릴|水管卷/, domains: ['valve', 'switch'] },
  { kind: 'irrigation', words: /irrigation controller|sprinkler controller|\brachio\b|rain ?bird|opensprinkler|\borbit\b|b ?hyve|bewasserungs(computer|steuerung)|programador de riego|programmateur|centralina irrigazione|sterownik nawadniania|controlador de rega|krmilnik (zalivanj|namakanj)|namakalni krmilnik/, domains: ['valve', 'switch', 'sensor', 'binary_sensor'], classes: ['enum', 'running'] },
  { kind: 'smartGarden', words: /click ?(and|&|n)? ?grow|aero ?garden|indoor garden|grow ?(light|lamp|box)|hydropon|pflanzenlampe|pflanzenlicht|lampara de cultivo|lampe horticole|coltivazione indoor|kweeklamp|lampa do roslin|luz de cultivo|(luc|lucka|svetilka) za rastline|фитолампа|植物育成|水耕|식물 ?(재배|등)|植物灯/, domains: ['light', 'switch', 'sensor'] },
  { kind: 'birdFeeder', words: /kus yemlig|bird ?feeder|vogelfutter|vogelhaus|comedero (de|para) (aves|pajaros)|mangeoire|mangiatoia|vogelvoeder|karmnik dla ptakow|comedouro (de|para) (aves|passaros)|pticj[aei] (krmilnic|hisic)|кормушка для птиц|バードフィーダー|새 ?모이|喂鸟/, domains: ['binary_sensor', 'camera', 'sensor'] },

  // Vehicles
  { kind: 'eScooter', words: /elektrikli scooter|e ?scooter|electric scooter|kick ?scooter|ninebot|segway|patinete|trottinette|monopattino|elektrische step|hulajnog|trotinete|\bskiro|самокат|電動キックボード|킥보드|滑板车/, domains: ['device_tracker', 'switch', 'binary_sensor', 'sensor'] },
  { kind: 'tractor', words: /traktor|tractor|tracteur|trattore|\btrekker\b|ciagnik|\btrator\b|трактор|トラクター|트랙터|拖拉机|ट्रैक्टर/, domains: ['device_tracker', 'binary_sensor', 'switch', 'sensor'] },
  { kind: 'caravan', words: /karavan|caravan|motor ?home|\bcamper\b|campervan|\brv\b|wohnmobil|wohnwagen|autocaravana|camping ?car|roulotte|kampeer(wagen|auto|bus)|\bkamper\b|przyczepa kempingowa|avtodom|pocitnisk[aei] prikolic|автодом|кемпер|キャンピングカー|캠핑카|房车/, domains: ['device_tracker', 'switch', 'binary_sensor', 'sensor'], classes: ['', 'battery', 'power', 'plug', 'temperature', 'connectivity'] },
  { kind: 'bicycle', words: /bisiklet|bicycle|\be ?bike\b|fahrrad|\bpedelec\b|bicicleta|\bvelo\b|bicicletta|\bfiets\b|\brower\b|kolo\b|kolesa? (na elektriko)?|elektricno kolo|велосипед|自転車|자전거|自行车|साइकिल/, domains: ['device_tracker', 'sensor'], classes: ['battery', ''], not: /exercise|heimtrainer|estatica|appartement|sobno/ },
  { kind: 'generator', words: /jenerator|\bgenerator\b|\bgenset\b|notstromaggregat|stromerzeuger|grupo electrogeno|generador|groupe electrogene|gruppo elettrogeno|generatore|noodaggregaat|agregat|gerador|генератор|発電機|발전기|发电机|जनरेटर/, domains: ['switch', 'sensor', 'binary_sensor'], classes: ['running', 'power', 'problem', ''], not: /wind|solar|ruzgar|vetrn/ },

  // Rooms: sport, music, sleep, small things
  { kind: 'treadmill', words: /kosu bandi|treadmill|walking ?pad|laufband|cinta de correr|tapis (de course|roulant)|loopband|bieznia|esteira|tekalna steza|trekalna steza|беговая дорож|ランニングマシン|러닝머신|跑步机|ट्रेडमिल/, domains: ['switch', 'sensor', 'binary_sensor'] },
  { kind: 'exerciseBike', words: /kondisyon bisiklet|exercise bike|heimtrainer|ergometer|peloton|bicicleta estatica|velo d appartement|cyclette|hometrainer|rower treningowy|bicicleta ergometrica|sobno kolo|велотренажер|エアロバイク|실내 ?자전거|动感单车/, domains: ['switch', 'sensor', 'binary_sensor'] },
  { kind: 'bathScale', words: /baskul|tarti\b|bathroom scale|body ?(scale|composition)|personenwaage|korperwaage|bascula|pese personne|balance connectee|bilancia|weegschaal|waga lazienk|balanca|\btehtnic|весы|体重計|체중계|体重秤/, domains: ['sensor'], classes: ['weight', ''] },
  { kind: 'toothbrush', words: /dis fircasi|tooth ?brush|oral ?b|sonicare|zahnburste|zahnbuerste|cepillo de dientes|brosse a dents|spazzolino|tandenborstel|szczoteczk|escova de dentes|zobna? scetk|зубн.. щ[её]тк|歯ブラシ|칫솔|牙刷/, domains: ['sensor', 'binary_sensor'] },
  { kind: 'arcade', words: /\barcade\b|flipper|pinball|\bmame\b|atari|spielautomat|игровой автомат|アーケード|오락기|街机/, domains: ['switch', 'binary_sensor'] },
  { kind: 'vrHeadset', words: /\bvr\b|oculus|meta quest|quest [23]\b|vive\b|vision pro|vr brille|vr bril|gogle vr|vr ocal/, domains: ['binary_sensor', 'switch', 'media_player'] },
  { kind: 'pixelClock', words: /awtrix|ulanzi|pixel ?(clock|display)|lametric|divoom|pixoo/, domains: ['light', 'switch'] },
  { kind: 'lightPanels', words: /nanoleaf|light panel|lichtpaneel|\bshapes\b|canvas \w{4}\b|\baurora \w{4}\b|svetlobn[ie] panel/, domains: ['light'] },
  { kind: 'neonSign', words: /\bneon|неон|ネオン|네온|霓虹/, domains: ['light', 'switch'] },
  { kind: 'nightLight', words: /gece lamba|night ?light|nachtlicht|luz de noche|luz nocturna|veilleuse|luce notturna|nachtlamp|lampka nocna|luz de presenca|nocna (luc|lucka)|ночник|常夜灯|취침등|수면등|小夜灯|नाइट लाइट/, domains: ['light', 'switch'], not: /night ?stand|nachttisch/ },
  { kind: 'floodlight', words: /projektor lamba|flood ?light|flutlicht|\bstrahler\b|foco exterior|projecteur exterieur|faretto esterno|\bfaro\b|schijnwerper|naswietlacz|holofote|reflektor|прожектор|投光器|투광등|泛光灯/, domains: ['light', 'switch'] },
  { kind: 'candles', words: /\bmumlar|\bmum (isig|lamba)|\bcandles?\b|\bkerzen?\b|\bvelas?\b|\bbougies?\b|\bcandele?\b|\bkaars(en)?\b|swiec|\bsvec[aei]\b|свеч|キャンドル|캔들|蜡烛/, domains: ['light', 'switch'] },
  { kind: 'utilityLight', words: /floresan|\btube light|led tube|batten|neonrohre|leuchtstoff|fluorescente|\breglette\b|\bplafoniera\b|tl ?(buis|lamp)|swietlowk|fluorescente|\bneonka\b|sijalka cev|люминесцентн|蛍光灯|형광등|日光灯/, domains: ['light', 'switch'] },

  // Sound, screens, remote controls
  { kind: 'voiceAssistant', words: /./, domains: ['assist_satellite'] },
  { kind: 'subwoofer', words: /subwoofer|\bsub mini\b|сабвуфер|サブウーファー|서브 ?우퍼|低音炮/, domains: ['media_player', 'switch'] },
  { kind: 'ceilingSpeaker', words: /tavan hoparlor|ceiling speaker|deckenlautsprecher|altavoz de techo|enceinte (de )?plafond|altoparlante da soffitto|plafondspeaker|glosnik sufitowy|coluna de teto|stropni zvocnik|потолочн.. (колонк|динамик)|天井スピーカー|천장 ?스피커|吸顶音箱/, domains: ['media_player', 'switch'] },
  { kind: 'avReceiver', words: /\bdenon\b|marantz|onkyo|yamaha (rx|av|mus)|\bpioneer vsx|\bavr\b|av receiver|\breceiver\b|\bamplifier\b|verstarker|verstaerker|amplificador|ampli(ficateur)?\b|amplificatore|sintoamplif|versterker|amplituner|wzmacniacz|sprejemnik|ojacevaln|ресивер|усилител|アンプ|앰프|리시버|功放/, domains: ['media_player', 'switch'], not: /sound ?bar/ },
  { kind: 'turntable', words: /pikap|turntable|record player|plattenspieler|tocadiscos|platine vinyle|giradischi|platenspeler|gramofon|gira discos|toca discos|проигрыватель|レコードプレーヤー|턴테이블|唱片机/, domains: ['media_player', 'switch'] },
  { kind: 'smartDisplay', words: /nest hub|echo show|smart display|google home hub/, domains: ['media_player'] },
  { kind: 'doorbell', words: /./, domains: ['event'], classes: ['doorbell'] },
  { kind: 'smartButton', words: /button|remote|\bdial\b|\bknob\b|\bcube\b|dimmer|dugme|taster|fernbedien|boton|\bmando\b|bouton|telecommande|pulsante|telecomando|\bknop|afstandsbed|przycisk|\bpilot\b|botao|controle|\bgumb|tipk|daljinc|daljinsk|кнопк|пульт|ボタン|リモコン|버튼|리모컨|按钮|遥控|बटन/, domains: ['event'] },
  { kind: 'irBlaster', words: /broadlink|\bir (blaster|remote|hub|transmitter)|infrared|infrarot|infrarojo|infrarrojo|infrarouge|infrarosso|infrarood|podczerwie|infravermelh|infrardec|harmony|switchbot hub|инфракрасн|赤外線|적외선|红外/, domains: ['remote'] },
]

const text = (e: HassEntity) => thingText(plainName(`${keyName(e.entity_id)} ${friendlyName(e)} ${idName(e.entity_id)}`))
const parked = new WeakMap<HassEntity, boolean>()
/** Whether a sensor tells of a car in its place (and not of a person) */
export const isParkingSpot = (e: HassEntity) => {
  let is = parked.get(e)
  if (is === undefined) parked.set(e, (is = PARKED.test(text(e))))
  return is
}
const SENSOR = ['sensor', 'binary_sensor', 'event']
/** A leak sensor under the washing machine is a leak sensor */
const SAFETY = ['moisture', 'smoke', 'gas', 'carbon_monoxide', 'vibration', 'motion', 'occupancy', 'presence']

/**
 * The kind of a device recognized by its name; undefined when no row fits, null for a sensor of a machine that says
 * nothing the plan can show (the water a washing machine used).
 */
export function namedKind(e: HassEntity): ItemKind | null | undefined {
  const d = domainOf(e.entity_id)
  const dc = deviceClass(e) ?? ''
  // A blind is a blind, also in the driveway
  if (d === 'cover' && ['blind', 'curtain', 'shade', 'shutter'].includes(dc)) return undefined
  const n = text(e)
  for (const r of NAMED) {
    if (!r.domains.includes(d) || !r.words.test(n) || r.not?.test(n)) continue
    if (!r.classes || !SENSOR.includes(d) || r.classes.includes(dc)) return r.kind
    if (r.owns && !SAFETY.includes(dc)) return null
  }
  return undefined
}

const APPLIANCES: ItemKind[] = ['dishwasher', 'dryer', 'washer', 'wineFridge', 'freezer', 'fridge', 'oven', 'cookerHood', 'stove', 'multicooker']
/** The household machine whose name the entity carries, whatever the entity is: also its lamp and its child lock (deviceParts.ts) */
export const machineOf = (e: HassEntity): ItemKind | undefined => {
  const n = text(e)
  return NAMED.find((r) => APPLIANCES.includes(r.kind) && r.words.test(n) && !r.not?.test(n))?.kind
}

/** Kinds that take any number of entities of the same kind: breakers of a fuse box, thermometers of a tank, pump, light and heater of a pool */
const GATHERS: ItemKind[] = ['pool', 'hotTub', 'fuseBox', 'powerMeter', 'bufferTank', 'manifold', 'ventilation', 'heatPump', 'beehive', 'sauna', 'greenhouse', 'homeBattery', 'irrigation']
/** One machine with several entities (its plug, its door, its power): one of each domain, the sensors as they come */
const MACHINES: ItemKind[] = [
  'washer', 'dryer', 'dishwasher', 'fridge', 'freezer', 'wineFridge', 'oven', 'stove', 'rangeHood', 'cookerHood', 'multicooker', 'standMixer', 'woodStove', 'treadmill', 'exerciseBike', 'smartGarden',
  'waterSoftener', 'waterPump', 'rainBarrel', 'well', 'windTurbine', 'solarInverter', 'ups', 'generator', 'serverRack', 'satelliteDish', 'toothbrush', 'bathScale',
  'garageDoor', 'gate', 'drivewayGate', 'barrier', 'parcelBox', 'mailbox', 'safe', 'petDoor', 'chickenCoop', 'gardenShed', 'doorbell', 'intercom', 'birdFeeder',
  'car', 'caravan', 'tractor', 'eScooter', 'bicycle', 'motorcycle', 'parkingSensor',
]
const HOODS: ItemKind[] = ['cookerHood', 'rangeHood']
/** An item of the plan takes no more than this many entities by itself */
const MAX_BOUND = 8

/** Whether an entity recognized as this kind belongs to this item of the plan as one more entity (same room or same device) */
export function joins(item: Item, e: HassEntity, kind: ItemKind) {
  // A hood is one, on the wall or over an island
  if (item.kind !== kind && !(HOODS.includes(item.kind) && HOODS.includes(kind))) return false
  const have = bindingsOf(item)
  if (!have.length || have.length >= MAX_BOUND) return false
  if (GATHERS.includes(kind)) return true
  if (!MACHINES.includes(kind)) return false
  const d = domainOf(e.entity_id)
  return d === 'sensor' || d === 'binary_sensor' || !have.some((id) => domainOf(id) === d)
}

const SHADES: [string, RegExp][] = [
  // Outside: slats on rails, wooden wings
  ['louver', /raffstore|raffst|aussen ?jalousi|zunanj[aeio]+ zaluz|\bkrpan|external venetian|outdoor venetian|brise ?soleil|\bbso\b|zaluzje fasad|veneziana estern|外付けブラインド|외부 ?블라인드|外百叶/],
  ['hinged', /\bpolkn|\boknic|fensterladen|klapplad|volets? battant|persiana a battente|\bluiken\b|okiennic|contraventana|portada de madera|ставень|雨戸|덧문/],
  ['zebra', /zebra|day ?(and|&) ?night|doppelrollo|\bplise|plissee|plisse|duorol/],
  ['curtain', /perde|curtain|drape|vorhang|gardine|cortina|rideau|\btend[ae]\b|gordijn|zaslon[ay]|firan|zaves|штор|занавес|カーテン|커튼|窗帘|पर्दा/],
  ['blinds', /jaluzi|venetian|jalousie|veneciana|venitien|veneziana|jaloezie|zaluzj|persianas? veneziana|zaluzij|жалюзи|ブラインド|블라인드|百叶|ब्लाइंड/],
  ['roller', /\bstor\b|roller|\brollos?\b|\bestor\b|enrouleur|rullo|rolgordijn|\brolo\b|senci[l]|\bscreen|рулонн|ロールスクリーン|롤스크린|卷帘/],
  ['shutter', /panjur|kepenk|shutter|rollladen|rolladen|rolllad|persiana|volet|tapparell|rolluik|rolet|estore|рольстав|ставни|シャッター|셔터|卷闸|शटर/],
]
/** What a cover in front of a window looks like: from its name, else from its class (Item.variant of the window) */
function shadeOf(e: HassEntity) {
  const byName = SHADES.find(([, re]) => re.test(text(e)))?.[0]
  if (byName) return byName
  return { curtain: 'curtain', blind: 'blinds', shade: 'roller', shutter: 'shutter' }[deviceClass(e) ?? ''] ?? 'roller'
}

/** What the name tells about the item beside its kind: what a meter counts, underfloor heating, a flat antenna, the type of shade */
export function namedExtra(kind: ItemKind, e: HassEntity): Partial<Item> {
  if (kind === 'window') return domainOf(e.entity_id) === 'cover' ? { variant: shadeOf(e) } : {}
  const n = text(e)
  switch (kind) {
    case 'thermostat':
      return FLOOR_HEATING.test(n) ? { led: 'floor' } : {}
    case 'flowMeter':
      return { variant: deviceClass(e) === 'gas' || /\bgaz\b|\bgas\b|plin/.test(n) ? 'gas' : 'water' }
    case 'satelliteDish':
      return { variant: /starlink/.test(n) ? 'flat' : 'dish' }
    case 'caravan':
      return /wohnwagen|\bcaravan\b|prikolic|roulotte|przyczepa/.test(n) ? { variant: 'trailer', len: 2.3, len2: 5.8 } : {}
    case 'motionSensor':
      return /presence|radar|mm ?wave|\bfp[12]e?\b|\bld24\d\d|anwesenheit|presencia|prisotnost|varlik/.test(`${n} ${deviceClass(e)}`) ? { variant: 'mmwave' } : {}
    default:
      return {}
  }
}
