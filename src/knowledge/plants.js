
// Información descriptiva de plantas.
// Organizada para LENS.

const UNKNOWN = 'No reconocido(a)'

const createPlant = (
  type,
  scientificName,
  family,
  originHabitat,
  characteristics,
  uses,
  care
) => ({
  type,
  scientificName,
  family,
  originHabitat,
  characteristics,
  uses,
  care
})

export const PLANT_KNOWLEDGE = {
  // FLORES ORNAMENTALES

  'Rosa': createPlant(
    'Planta ornamental',
    'Rosa spp.',
    'Rosaceae',
    'Originaria principalmente de regiones templadas del hemisferio norte.',
    'Tiene tallos generalmente espinosos y flores de distintos colores.',
    'Ornamentación, jardinería y perfumería.',
    'Necesita luz solar, suelo con buen drenaje y riego moderado.'
  ),

  'Girasol': createPlant(
    'Planta herbácea',
    'Helianthus annuus',
    'Asteraceae',
    'Originario de América del Norte.',
    'Presenta grandes capítulos florales amarillos y semillas comestibles.',
    'Producción de semillas, aceite y ornamentación.',
    'Necesita abundante luz solar y suelo bien drenado.'
  ),

  'Tulipán': createPlant(
    'Planta bulbosa',
    'Tulipa spp.',
    'Liliaceae',
    'Originario principalmente de Asia central.',
    'Produce flores grandes con forma de copa y diversos colores.',
    'Ornamentación y jardinería.',
    'Requiere suelo drenado y condiciones adecuadas de temperatura.'
  ),

  'Orquídea': createPlant(
    'Planta epífita o terrestre',
    'Orchidaceae',
    'Orchidaceae',
    'Se encuentra en regiones tropicales, subtropicales y templadas.',
    'Posee flores complejas y gran diversidad de formas.',
    'Ornamentación y conservación botánica.',
    'Sus necesidades de luz, humedad y riego dependen de la especie.'
  ),

  'Margarita': createPlant(
    'Planta herbácea',
    'Bellis perennis',
    'Asteraceae',
    'Originaria de Europa y regiones mediterráneas.',
    'Presenta flores con centro amarillo y pétalos generalmente blancos.',
    'Ornamentación y jardinería.',
    'Necesita luz abundante y suelo con buen drenaje.'
  ),

  'Lirio': createPlant(
    'Planta bulbosa',
    'Lilium spp.',
    'Liliaceae',
    'Originario de regiones templadas del hemisferio norte.',
    'Produce flores grandes y vistosas.',
    'Ornamentación y jardinería.',
    'Necesita suelo fértil, drenaje adecuado y luz suficiente.'
  ),

  'Hibisco': createPlant(
    'Arbusto ornamental',
    'Hibiscus rosa-sinensis',
    'Malvaceae',
    'Originario de regiones tropicales de Asia.',
    'Tiene flores grandes y coloridas.',
    'Ornamentación y jardinería.',
    'Necesita luz solar, calor y riego regular.'
  ),

  'Lavanda': createPlant(
    'Planta aromática',
    'Lavandula angustifolia',
    'Lamiaceae',
    'Originaria de la región mediterránea.',
    'Tiene hojas aromáticas y flores generalmente violetas.',
    'Perfumería, ornamentación y aromatización.',
    'Necesita sol directo y suelo con excelente drenaje.'
  ),

  'Jazmín': createPlant(
    'Arbusto o planta trepadora',
    'Jasminum spp.',
    'Oleaceae',
    'Originario de regiones tropicales y subtropicales.',
    'Produce flores generalmente blancas y fragantes.',
    'Perfumería y ornamentación.',
    'Necesita luz abundante y riego moderado.'
  ),

  'Clavel': createPlant(
    'Planta herbácea',
    'Dianthus caryophyllus',
    'Caryophyllaceae',
    'Originario de la región mediterránea.',
    'Tiene flores con pétalos dentados y variados colores.',
    'Floristería y ornamentación.',
    'Necesita luz solar y suelo bien drenado.'
  ),

  'Crisantemo': createPlant(
    'Planta ornamental',
    'Chrysanthemum spp.',
    'Asteraceae',
    'Originario principalmente de Asia.',
    'Presenta flores compuestas de numerosos pétalos.',
    'Floristería y jardinería.',
    'Necesita luz abundante y riego controlado.'
  ),

  'Dalia': createPlant(
    'Planta herbácea tuberosa',
    'Dahlia pinnata',
    'Asteraceae',
    'Originaria de México y América Central.',
    'Produce flores grandes de diferentes formas y colores.',
    'Ornamentación y jardinería.',
    'Necesita sol y suelo fértil con buen drenaje.'
  ),

  'Cantuta': createPlant(
    'Arbusto ornamental andino',
    'Cantua buxifolia',
    'Polemoniaceae',
    'Originaria de los Andes de Sudamérica.',
    'Tiene flores tubulares de colores intensos y es emblemática de los Andes.',
    'Ornamentación y valor cultural.',
    'Necesita buena iluminación y suelo drenado.'
  ),

  'Amancaes': createPlant(
    'Planta bulbosa',
    'Ismene amancaes',
    'Amaryllidaceae',
    'Originaria de la costa central del Perú.',
    'Produce flores amarillas y presenta un ciclo de crecimiento estacional.',
    'Valor ornamental y cultural.',
    'Necesita condiciones adecuadas de humedad durante su crecimiento.'
  ),

  // ÁRBOLES Y FRUTALES

  'Palto': createPlant(
    'Árbol frutal',
    'Persea americana',
    'Lauraceae',
    'Originario de Mesoamérica.',
    'Produce frutos conocidos como paltas o aguacates.',
    'Producción de alimentos y cultivo agrícola.',
    'Necesita suelo drenado, luz solar y riego adecuado.'
  ),

  'Mango': createPlant(
    'Árbol frutal',
    'Mangifera indica',
    'Anacardiaceae',
    'Originario del sur de Asia.',
    'Produce frutos carnosos de pulpa dulce.',
    'Alimentación y producción agrícola.',
    'Necesita clima cálido, luz solar y suelo drenado.'
  ),

  'Limonero': createPlant(
    'Árbol frutal',
    'Citrus limon',
    'Rutaceae',
    'Originario de Asia.',
    'Produce frutos amarillos de sabor ácido y hojas aromáticas.',
    'Alimentación y producción de cítricos.',
    'Necesita luz solar y riego regular sin encharcamiento.'
  ),

  'Naranjo': createPlant(
    'Árbol frutal',
    'Citrus sinensis',
    'Rutaceae',
    'Originario de Asia.',
    'Produce frutos cítricos de pulpa generalmente dulce.',
    'Alimentación y producción agrícola.',
    'Necesita sol y suelo con buen drenaje.'
  ),

  'Manzano': createPlant(
    'Árbol frutal',
    'Malus domestica',
    'Rosaceae',
    'Originario de Asia central.',
    'Produce manzanas de diferentes tamaños y variedades.',
    'Alimentación y producción agrícola.',
    'Necesita suelo fértil y condiciones climáticas apropiadas.'
  ),

  'Vid': createPlant(
    'Planta trepadora frutal',
    'Vitis vinifera',
    'Vitaceae',
    'Originaria de la región mediterránea y Asia occidental.',
    'Produce racimos de uvas.',
    'Alimentación y producción vitivinícola.',
    'Necesita luz solar y soporte para su crecimiento.'
  ),

  'Uva borgoña': createPlant(
    'Vid frutal',
    'Vitis labrusca',
    'Vitaceae',
    'Cultivada en diferentes regiones de América.',
    'Produce uvas oscuras utilizadas como fruta y para elaboración de bebidas.',
    'Alimentación y producción agrícola.',
    'Necesita luz solar, soporte y suelo drenado.'
  ),

  'Uva quebranta': createPlant(
    'Vid frutal',
    'Vitis vinifera',
    'Vitaceae',
    'Variedad tradicional cultivada en la costa del Perú.',
    'Es una variedad de uva adaptada a zonas vitivinícolas peruanas.',
    'Producción agrícola y elaboración de productos derivados de la uva.',
    'Necesita luz solar y condiciones adecuadas de suelo y riego.'
  ),

  'Chirimoya': createPlant(
    'Árbol frutal',
    'Annona cherimola',
    'Annonaceae',
    'Originaria de los Andes de Sudamérica.',
    'Produce frutos verdes con pulpa blanca y dulce.',
    'Alimentación y producción frutícola.',
    'Necesita clima adecuado, suelo drenado y protección frente a condiciones extremas.'
  ),

  'Chirimoya de Cascas': createPlant(
    'Árbol frutal',
    'Annona cherimola',
    'Annonaceae',
    'Cultivada en Cascas, región La Libertad, Perú.',
    'Corresponde a chirimoya cultivada en una zona productora reconocida.',
    'Producción frutícola y alimentación.',
    'Necesita suelo drenado, humedad adecuada y condiciones favorables de cultivo.'
  ),

  'Lúcuma': createPlant(
    'Árbol frutal',
    'Pouteria lucuma',
    'Sapotaceae',
    'Originaria de los Andes de Sudamérica.',
    'Produce frutos de pulpa amarilla y textura harinosa.',
    'Alimentación y elaboración de productos derivados.',
    'Necesita clima apropiado, luz solar y suelo drenado.'
  ),

  'Lúcuma de Cascas': createPlant(
    'Árbol frutal',
    'Pouteria lucuma',
    'Sapotaceae',
    'Cultivada en Cascas, región La Libertad, Perú.',
    'Es lúcuma cultivada en una zona agrícola peruana.',
    'Producción frutícola y alimentación.',
    'Necesita suelo drenado, luz solar y riego adecuado.'
  ),

  'Anón': createPlant(
    'Árbol frutal',
    'Annona squamosa',
    'Annonaceae',
    'Originario de América tropical.',
    'Produce frutos con pulpa dulce y segmentos exteriores característicos.',
    'Alimentación y producción frutícola.',
    'Necesita clima cálido y suelo bien drenado.'
  ),

  'Membrillo': createPlant(
    'Árbol frutal',
    'Cydonia oblonga',
    'Rosaceae',
    'Originario de Asia occidental.',
    'Produce frutos aromáticos generalmente amarillos.',
    'Alimentación y elaboración de conservas.',
    'Necesita luz solar y suelo fértil.'
  ),

  'Zapote': createPlant(
    'Árbol frutal',
    'Pouteria sapota',
    'Sapotaceae',
    'Originario de América tropical.',
    'Produce frutos carnosos y pulpa dulce.',
    'Alimentación y producción frutícola.',
    'Necesita clima cálido y suelo drenado.'
  ),

  'Guayabo': createPlant(
    'Árbol frutal',
    'Psidium guajava',
    'Myrtaceae',
    'Originario de América tropical.',
    'Produce frutos aromáticos con numerosas semillas.',
    'Alimentación y producción agrícola.',
    'Se adapta a diferentes suelos y necesita luz solar.'
  ),

  'Papayo': createPlant(
    'Planta arborescente frutal',
    'Carica papaya',
    'Caricaceae',
    'Originaria de América tropical.',
    'Tiene un tallo generalmente único y frutos grandes.',
    'Alimentación y producción agrícola.',
    'Necesita clima cálido, luz abundante y riego regular.'
  ),

  'Cocotero': createPlant(
    'Palmera',
    'Cocos nucifera',
    'Arecaceae',
    'Se encuentra en regiones tropicales costeras.',
    'Produce cocos con una cubierta fibrosa y una cavidad con agua.',
    'Alimentación y aprovechamiento de fibras.',
    'Necesita clima cálido y humedad suficiente.'
  ),

  'Aguaje': createPlant(
    'Palmera amazónica',
    'Mauritia flexuosa',
    'Arecaceae',
    'Originaria de Sudamérica tropical; frecuente en aguajales amazónicos.',
    'Produce frutos escamosos de color rojizo.',
    'Alimentación y aprovechamiento tradicional.',
    'Crece en ambientes húmedos y suelos inundables.'
  ),

  'Camu camu': createPlant(
    'Arbusto o árbol frutal',
    'Myrciaria dubia',
    'Myrtaceae',
    'Originario de la Amazonía occidental.',
    'Produce frutos pequeños y rojizos.',
    'Alimentación y producción de productos frutales.',
    'Crece en ambientes húmedos y zonas inundables.'
  ),

  'Aguaymanto': createPlant(
    'Planta herbácea frutal',
    'Physalis peruviana',
    'Solanaceae',
    'Originario de los Andes sudamericanos.',
    'Produce frutos anaranjados protegidos por un cáliz parecido a un farol.',
    'Alimentación y producción agrícola.',
    'Necesita luz solar y suelo con buen drenaje.'
  ),

  'Tumbo': createPlant(
    'Planta trepadora frutal',
    'Passiflora tripartita',
    'Passifloraceae',
    'Originaria de regiones andinas de Sudamérica.',
    'Produce frutos alargados de pulpa aromática.',
    'Alimentación y producción frutícola.',
    'Necesita soporte, luz y suelo húmedo con drenaje.'
  ),

  'Cocona': createPlant(
    'Planta herbácea frutal',
    'Solanum sessiliflorum',
    'Solanaceae',
    'Originaria de la Amazonía sudamericana.',
    'Produce frutos amarillos o anaranjados.',
    'Alimentación y producción agrícola.',
    'Necesita clima cálido y suelo húmedo.'
  ),

  // CULTIVOS ANDINOS

  'Papa': createPlant(
    'Planta herbácea tuberosa',
    'Solanum tuberosum',
    'Solanaceae',
    'Originaria de los Andes sudamericanos.',
    'Produce tubérculos subterráneos de numerosas variedades.',
    'Alimentación y agricultura.',
    'Necesita suelo suelto, fértil y humedad adecuada.'
  ),

  'Camote': createPlant(
    'Planta herbácea rastrera',
    'Ipomoea batatas',
    'Convolvulaceae',
    'Originaria de América tropical.',
    'Produce raíces tuberosas comestibles.',
    'Alimentación y producción agrícola.',
    'Necesita temperaturas cálidas y suelo drenado.'
  ),

  'Quinua': createPlant(
    'Planta herbácea cultivada',
    'Chenopodium quinoa',
    'Amaranthaceae',
    'Originaria de la región andina de Sudamérica.',
    'Produce semillas comestibles y presenta gran diversidad de variedades.',
    'Alimentación y agricultura.',
    'Se adapta a diferentes condiciones andinas y necesita suelo drenado.'
  ),

  'Kiwicha': createPlant(
    'Planta herbácea cultivada',
    'Amaranthus caudatus',
    'Amaranthaceae',
    'Originaria de los Andes sudamericanos.',
    'Produce pequeñas semillas comestibles y espigas florales.',
    'Alimentación y producción agrícola.',
    'Necesita luz solar y suelo bien drenado.'
  ),

  'Cañihua': createPlant(
    'Planta herbácea cultivada',
    'Chenopodium pallidicaule',
    'Amaranthaceae',
    'Originaria de los Andes, especialmente del altiplano.',
    'Produce semillas pequeñas y presenta adaptación a condiciones de altura.',
    'Alimentación y agricultura andina.',
    'Se desarrolla en ambientes fríos y suelos adecuados.'
  ),

  'Maca': createPlant(
    'Planta herbácea',
    'Lepidium meyenii',
    'Brassicaceae',
    'Originaria de los Andes centrales del Perú.',
    'Presenta una raíz engrosada y adaptación a grandes altitudes.',
    'Alimentación y cultivo tradicional.',
    'Crece en ambientes altoandinos y condiciones de clima frío.'
  ),

  'Oca': createPlant(
    'Planta herbácea tuberosa',
    'Oxalis tuberosa',
    'Oxalidaceae',
    'Originaria de los Andes.',
    'Produce tubérculos comestibles de diferentes colores.',
    'Alimentación y agricultura andina.',
    'Necesita suelo suelto y humedad adecuada.'
  ),

  'Olluco': createPlant(
    'Planta herbácea tuberosa',
    'Ullucus tuberosus',
    'Basellaceae',
    'Originario de los Andes sudamericanos.',
    'Produce tubérculos comestibles de diversos colores.',
    'Alimentación y agricultura andina.',
    'Necesita temperaturas moderadas y humedad adecuada.'
  ),

  'Mashua': createPlant(
    'Planta herbácea tuberosa',
    'Tropaeolum tuberosum',
    'Tropaeolaceae',
    'Originaria de los Andes.',
    'Produce tubérculos comestibles y tallos trepadores.',
    'Alimentación y agricultura tradicional.',
    'Se adapta a condiciones de altura y necesita suelo drenado.'
  ),

  'Tarwi': createPlant(
    'Planta leguminosa',
    'Lupinus mutabilis',
    'Fabaceae',
    'Originaria de los Andes.',
    'Produce semillas ricas en proteínas.',
    'Alimentación y agricultura.',
    'Necesita buena iluminación y suelo con drenaje.'
  ),

  'Yacón': createPlant(
    'Planta herbácea tuberosa',
    'Smallanthus sonchifolius',
    'Asteraceae',
    'Originaria de los Andes.',
    'Produce raíces tuberosas de sabor dulce.',
    'Alimentación y cultivo tradicional.',
    'Necesita suelo fértil y humedad adecuada.'
  ),

  'Arracacha': createPlant(
    'Planta herbácea tuberosa',
    'Arracacia xanthorrhiza',
    'Apiaceae',
    'Originaria de los Andes sudamericanos.',
    'Produce raíces comestibles de pulpa generalmente amarilla o blanca.',
    'Alimentación y agricultura.',
    'Necesita suelo profundo y húmedo con buen drenaje.'
  ),

  // PLANTAS EMBLEMÁTICAS Y FORESTALES DEL PERÚ

  'Puya de Raimondi': createPlant(
    'Planta monocárpica gigante',
    'Puya raimondii',
    'Bromeliaceae',
    'Endémica de los Andes de Perú y Bolivia.',
    'Es una de las bromelias más grandes del mundo y desarrolla una enorme inflorescencia.',
    'Importancia ecológica y conservación.',
    'Está adaptada a ambientes altoandinos y no requiere cuidados domésticos comunes.'
  ),

  'Árbol de la quina': createPlant(
    'Árbol o arbusto',
    'Cinchona officinalis',
    'Rubiaceae',
    'Originario de los Andes tropicales.',
    'Su corteza contiene alcaloides naturales y forma parte de la historia botánica peruana.',
    'Importancia histórica, botánica y medicinal tradicional.',
    'Crece en ambientes andinos húmedos.'
  ),

  'Molle': createPlant(
    'Árbol',
    'Schinus molle',
    'Anacardiaceae',
    'Originario de Sudamérica.',
    'Tiene hojas aromáticas y frutos pequeños agrupados en racimos.',
    'Ornamentación, sombra y usos tradicionales.',
    'Tolera condiciones secas y necesita suelo drenado.'
  ),

  'Queñua': createPlant(
    'Árbol andino',
    'Polylepis spp.',
    'Rosaceae',
    'Habita zonas altoandinas de Sudamérica.',
    'Presenta corteza laminada y adaptación a ambientes de altura.',
    'Conservación de ecosistemas y protección del suelo.',
    'Se desarrolla en condiciones altoandinas.'
  ),

  'Tara': createPlant(
    'Árbol o arbusto',
    'Tara spinosa',
    'Fabaceae',
    'Originaria de Sudamérica y presente en los Andes peruanos.',
    'Produce vainas utilizadas tradicionalmente para obtener taninos.',
    'Aprovechamiento forestal y producción de taninos.',
    'Tolera condiciones secas y suelos drenados.'
  ),

  'Huarango': createPlant(
    'Árbol',
    'Prosopis spp.',
    'Fabaceae',
    'Presente en zonas áridas de Sudamérica.',
    'Tiene raíces profundas y adaptación a ambientes secos.',
    'Sombra, conservación del suelo y aprovechamiento tradicional.',
    'Tolera sequías y necesita poco riego una vez establecido.'
  ),

  'Algarrobo': createPlant(
    'Árbol',
    'Prosopis pallida',
    'Fabaceae',
    'Nativo de zonas áridas de Perú y otros países sudamericanos.',
    'Produce vainas y está adaptado a ambientes secos.',
    'Alimentación, sombra y conservación de ecosistemas.',
    'Tolera sequías y suelos arenosos.'
  ),

  'Aliso': createPlant(
    'Árbol',
    'Alnus acuminata',
    'Betulaceae',
    'Presente en bosques montanos de los Andes.',
    'Tiene hojas caducas y puede contribuir al enriquecimiento del suelo.',
    'Reforestación y protección de cuencas.',
    'Prefiere ambientes húmedos y suelos bien drenados.'
  ),

  'Quishuar': createPlant(
    'Árbol andino',
    'Buddleja incana',
    'Scrophulariaceae',
    'Originario de regiones altoandinas.',
    'Presenta hojas alargadas y adaptación a condiciones de altura.',
    'Reforestación y conservación de ecosistemas andinos.',
    'Se desarrolla en ambientes de montaña.'
  ),

  'Chachacomo': createPlant(
    'Árbol andino',
    'Escallonia resinosa',
    'Escalloniaceae',
    'Presente en zonas andinas de Sudamérica.',
    'Es un árbol de follaje denso adaptado a ambientes de montaña.',
    'Reforestación y protección de suelos.',
    'Necesita condiciones apropiadas de altura y drenaje.'
  ),

  'Palo verde': createPlant(
    'Árbol',
    'Parkinsonia aculeata',
    'Fabaceae',
    'Originario de regiones cálidas de América.',
    'Tiene ramas verdes y hojas pequeñas.',
    'Ornamentación, sombra y revegetación.',
    'Tolera condiciones secas y necesita sol.'
  ),

  'Totora': createPlant(
    'Planta acuática emergente',
    'Schoenoplectus californicus',
    'Cyperaceae',
    'Habita humedales, lagunas y orillas de cuerpos de agua.',
    'Presenta tallos largos y flexibles.',
    'Elaboración tradicional de objetos y protección de humedales.',
    'Necesita agua abundante y ambientes húmedos.'
  ),

  'Ichu': createPlant(
    'Gramínea altoandina',
    'Jarava ichu',
    'Poaceae',
    'Habita pastizales de los Andes.',
    'Forma macollas y está adaptada a condiciones frías y secas.',
    'Forraje y protección del suelo.',
    'Crece en ambientes altoandinos.'
  ),

  'Achiote': createPlant(
    'Arbusto o pequeño árbol',
    'Bixa orellana',
    'Bixaceae',
    'Originario de América tropical.',
    'Produce frutos con semillas cubiertas de pigmento rojizo.',
    'Colorante natural y usos tradicionales.',
    'Necesita clima cálido, luz y humedad moderada.'
  ),

  'Sacha inchi': createPlant(
    'Planta trepadora',
    'Plukenetia volubilis',
    'Euphorbiaceae',
    'Originaria de la Amazonía sudamericana.',
    'Produce frutos estrellados con semillas.',
    'Producción de alimentos y aceite vegetal.',
    'Necesita clima cálido, humedad y soporte para trepar.'
  ),

  'Aguaje': createPlant(
    'Palmera amazónica',
    'Mauritia flexuosa',
    'Arecaceae',
    'Originaria de Sudamérica tropical.',
    'Crece en zonas pantanosas y produce frutos escamosos.',
    'Alimentación y aprovechamiento tradicional.',
    'Necesita ambientes húmedos.'
  ),

  'Shihuahuaco': createPlant(
    'Árbol forestal',
    'Dipteryx micrantha',
    'Fabaceae',
    'Presente en bosques amazónicos.',
    'Es un árbol de gran tamaño y crecimiento lento.',
    'Importancia ecológica y forestal.',
    'Se desarrolla en bosques tropicales húmedos.'
  ),

  'Caoba': createPlant(
    'Árbol forestal',
    'Swietenia macrophylla',
    'Meliaceae',
    'Originario de América tropical.',
    'Es un árbol grande de madera apreciada.',
    'Aprovechamiento forestal y conservación.',
    'Crece en bosques tropicales.'
  ),

  'Sangre de grado': createPlant(
    'Árbol amazónico',
    'Croton lechleri',
    'Euphorbiaceae',
    'Originario de regiones tropicales de Sudamérica.',
    'Produce una savia rojiza característica.',
    'Uso tradicional y estudio botánico.',
    'Crece en ambientes tropicales húmedos.'
  ),

  'Uña de gato': createPlant(
    'Planta trepadora',
    'Uncaria tomentosa',
    'Rubiaceae',
    'Originaria de bosques tropicales de Sudamérica.',
    'Presenta tallos trepadores con estructuras curvas parecidas a uñas.',
    'Uso tradicional y estudio botánico.',
    'Crece en ambientes tropicales.'
  ),

  'Huito': createPlant(
    'Árbol amazónico',
    'Genipa americana',
    'Rubiaceae',
    'Originario de América tropical.',
    'Produce frutos carnosos y semillas numerosas.',
    'Alimentación y usos tradicionales.',
    'Necesita clima cálido y humedad.'
  ),

  // PLANTAS AROMÁTICAS Y MEDICINALES

  'Muña': createPlant(
    'Planta aromática',
    'Minthostachys mollis',
    'Lamiaceae',
    'Originaria de regiones andinas.',
    'Tiene hojas pequeñas y aroma intenso.',
    'Uso tradicional como hierba aromática.',
    'Necesita buena iluminación y suelo drenado.'
  ),

  'Huacatay': createPlant(
    'Planta herbácea aromática',
    'Tagetes minuta',
    'Asteraceae',
    'Originaria de Sudamérica.',
    'Tiene hojas muy aromáticas y flores pequeñas.',
    'Condimento tradicional de la gastronomía andina.',
    'Necesita sol y suelo con buen drenaje.'
  ),

  'Paico': createPlant(
    'Planta herbácea aromática',
    'Dysphania ambrosioides',
    'Amaranthaceae',
    'Originaria de América.',
    'Tiene hojas aromáticas y pequeñas flores verdes.',
    'Uso tradicional y condimentario.',
    'Crece en suelos variados y necesita luz.'
  ),

  'Matico': createPlant(
    'Planta medicinal tradicional',
    'Piper aduncum',
    'Piperaceae',
    'Originaria de América tropical.',
    'Es un arbusto con hojas aromáticas e inflorescencias alargadas.',
    'Uso tradicional y estudio botánico.',
    'Crece en ambientes cálidos y húmedos.'
  ),

  'Hercampuri': createPlant(
    'Planta herbácea andina',
    'Gentianella alborosea',
    'Gentianaceae',
    'Originaria de los Andes del Perú.',
    'Es una planta pequeña con flores y tejidos de sabor amargo.',
    'Uso tradicional y estudio botánico.',
    'Crece en ambientes altoandinos.'
  ),

  'Cola de caballo': createPlant(
    'Planta vascular sin semillas',
    'Equisetum arvense',
    'Equisetaceae',
    'Se encuentra en regiones templadas y húmedas.',
    'Tiene tallos articulados y no produce flores ni semillas.',
    'Estudio botánico y uso tradicional.',
    'Prefiere suelos húmedos.'
  ),

  'Diente de león': createPlant(
    'Planta herbácea',
    'Taraxacum officinale',
    'Asteraceae',
    'Originario de Eurasia y extendido por muchas regiones.',
    'Tiene flores amarillas y frutos con estructuras plumosas.',
    'Alimentación y estudio botánico.',
    'Crece en diferentes suelos y necesita luz.'
  ),

  'Cannabis (marihuana)': createPlant(
    'Planta herbácea',
    'Cannabis sativa',
    'Cannabaceae',
    'Originaria de Asia central y extendida por distintas regiones.',
    'Presenta hojas palmeadas con foliolos alargados y flores pequeñas.',
    'Importancia botánica, agrícola e histórica.',
    'Sus características varían según la variedad y el entorno.'
  ),

  // PLANTAS ACUÁTICAS

  'Nenúfar': createPlant(
    'Planta acuática',
    'Nymphaea spp.',
    'Nymphaeaceae',
    'Habita lagunas, estanques y aguas tranquilas.',
    'Tiene hojas flotantes y flores que emergen sobre el agua.',
    'Ornamentación de estanques y ecosistemas acuáticos.',
    'Necesita agua y exposición solar apropiada.'
  ),

  'Flor de loto': createPlant(
    'Planta acuática',
    'Nelumbo nucifera',
    'Nelumbonaceae',
    'Originaria de Asia.',
    'Tiene hojas grandes y flores vistosas que emergen del agua.',
    'Ornamentación y valor cultural.',
    'Necesita agua y abundante luz solar.'
  ),

  'Musgo': createPlant(
    'Planta no vascular',
    'Bryophyta',
    'Bryophyta',
    'Habita ambientes húmedos y sombreados.',
    'No posee flores ni raíces verdaderas y se reproduce mediante esporas.',
    'Importancia ecológica y conservación de humedad.',
    'Necesita humedad y protección frente a la desecación.'
  ),

  'Liquen': createPlant(
    'Organismo simbiótico',
    UNKNOWN,
    UNKNOWN,
    'Se encuentra sobre rocas, árboles y distintos sustratos.',
    'Es una asociación entre un hongo y un organismo fotosintético.',
    'Indicador ambiental y componente de ecosistemas.',
    'No requiere cuidados domésticos convencionales.'
  )
}

// Información general para plantas que todavía no tienen
// una ficha botánica específica.

const DEFAULT_PLANT_KNOWLEDGE = {
  type: 'Planta',
  scientificName: UNKNOWN,
  family: UNKNOWN,
  originHabitat: 'Información específica de origen y hábitat pendiente de verificar.',
  characteristics: 'Planta identificada visualmente. Sus características dependen de la especie.',
  uses: 'Los usos específicos dependen de la especie y deben verificarse.',
  care: 'Los cuidados dependen de la especie y de sus condiciones ambientales.'
}

export function getPlantKnowledge(name) {
  if (!name) return null

  return PLANT_KNOWLEDGE[name] || {
    ...DEFAULT_PLANT_KNOWLEDGE
  }
}
