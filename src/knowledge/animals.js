// Información descriptiva de animales.
// Extraída de analyzer.js.

const UNKNOWN='No reconocido(a)'

export const ANIMAL_KNOWLEDGE={
  'Vaca':{
    type:'Mamífero doméstico',scientificName:'Bos taurus',
    family:'Bovidae',originHabitat:'Granjas, pastizales y praderas.',
    diet:'Herbívora. Consume pasto, hierbas y forraje.',
    behavior:'Es social y suele vivir en grupos.'
  },
  'Caballo':{
    type:'Mamífero',scientificName:'Equus ferus caballus',
    family:'Equidae',originHabitat:'Praderas, pastizales y campos abiertos.',
    diet:'Herbívoro. Consume pasto y forraje.',
    behavior:'Es social, activo y alerta.'
  },
  'Perro':{
    type:'Mamífero doméstico',scientificName:'Canis lupus familiaris',
    family:'Canidae',originHabitat:'Convive con los seres humanos en hogares y otros entornos.',
    diet:'Omnívoro. Su alimentación doméstica puede incluir alimentos animales y vegetales.',
    behavior:'Es social y puede formar vínculos con personas y otros animales.'
  },
  'Gato':{
    type:'Mamífero doméstico',scientificName:'Felis catus',
    family:'Felidae',originHabitat:'Hogares y entornos rurales o urbanos.',
    diet:'Carnívoro. Consume principalmente alimentos de origen animal.',
    behavior:'Es curioso, territorial e independiente.'
  },
  'Oveja':{
    type:'Mamífero doméstico',scientificName:'Ovis aries',
    family:'Bovidae',originHabitat:'Pastizales, praderas y zonas rurales.',
    diet:'Herbívora. Consume pasto y hierbas.',
    behavior:'Es social y vive en rebaños.'
  },
  'Cabra':{
    type:'Mamífero',scientificName:'Capra hircus',
    family:'Bovidae',originHabitat:'Zonas montañosas, rocosas y granjas.',
    diet:'Herbívora. Consume hierbas, hojas y arbustos.',
    behavior:'Es curiosa, ágil y sociable.'
  },
  'Conejo':{
    type:'Mamífero',scientificName:'Oryctolagus cuniculus',
    family:'Leporidae',originHabitat:'Praderas y matorrales.',
    diet:'Herbívoro. Consume hierbas y hojas.',
    behavior:'Es cauteloso y suele buscar refugio.'
  },
  'Gallina':{
    type:'Ave doméstica',scientificName:'Gallus gallus domesticus',
    family:'Phasianidae',originHabitat:'Granjas y corrales.',
    diet:'Omnívora. Consume semillas, granos e insectos.',
    behavior:'Es social y busca alimento en el suelo.'
  },
  'Llama':{
    type:'Mamífero',scientificName:'Lama glama',
    family:'Camelidae',originHabitat:'Andes sudamericanos.',
    diet:'Herbívora. Consume pastos y hierbas.',
    behavior:'Es social y está adaptada a terrenos de altura.'
  },
  'Alpaca':{
    type:'Mamífero',scientificName:'Vicugna pacos',
    family:'Camelidae',originHabitat:'Pastizales y bofedales andinos.',
    diet:'Herbívora. Consume pastos.',
    behavior:'Es social y suele vivir en grupos.'
  },
  'Vicuña':{
    type:'Mamífero silvestre',scientificName:'Vicugna vicugna',
    family:'Camelidae',originHabitat:'Andes sudamericanos y zonas altoandinas.',
    diet:'Herbívora. Consume pastos.',
    behavior:'Es gregaria y permanece alerta.'
  },
  'Cóndor andino':{
    type:'Ave',scientificName:'Vultur gryphus',
    family:'Cathartidae',originHabitat:'Cordillera de los Andes.',
    diet:'Carroñero. Consume animales muertos.',
    behavior:'Planea aprovechando las corrientes de aire.'
  },
  'Oso de anteojos':{
    type:'Mamífero',scientificName:'Tremarctos ornatus',
    family:'Ursidae',originHabitat:'Bosques andinos y bosques nublados.',
    diet:'Omnívoro. Consume frutos y plantas.',
    behavior:'Es generalmente solitario y puede trepar árboles.'
  },
  'Jaguar':{
    type:'Mamífero',scientificName:'Panthera onca',
    family:'Felidae',originHabitat:'Selvas, bosques y humedales de América.',
    diet:'Carnívoro. Consume diferentes animales.',
    behavior:'Es solitario y territorial.'
  },
  'Ronsoco':{
    type:'Mamífero',scientificName:'Hydrochoerus hydrochaeris',
    family:'Caviidae',originHabitat:'Humedales y riberas de Sudamérica.',
    diet:'Herbívoro. Consume pastos y plantas acuáticas.',
    behavior:'Es social y semiacuático.'
  },
  'Tucán':{
    type:'Ave',scientificName:UNKNOWN,family:'Ramphastidae',
    originHabitat:'Selvas tropicales y bosques húmedos.',
    diet:'Principalmente frugívoro.',
    behavior:'Vive y busca alimento entre los árboles.'
  },
  'Delfín rosado':{
    type:'Mamífero acuático',scientificName:'Inia geoffrensis',
    family:'Iniidae',originHabitat:'Ríos y lagunas de la cuenca amazónica.',
    diet:'Carnívoro. Consume principalmente peces.',
    behavior:'Utiliza la ecolocalización para orientarse.'
  },
  'Elefante':{
    type:'Mamífero',scientificName:UNKNOWN,family:'Elephantidae',
    originHabitat:'Sabanas y bosques de África y Asia.',
    diet:'Herbívoro.',
    behavior:'Es social y suele vivir en grupos familiares.'
  },
  'León':{
    type:'Mamífero',scientificName:'Panthera leo',
    family:'Felidae',originHabitat:'Sabanas y pastizales africanos.',
    diet:'Carnívoro.',
    behavior:'Vive en grupos sociales llamados manadas.'
  },
  'Tigre':{
    type:'Mamífero',scientificName:'Panthera tigris',
    family:'Felidae',originHabitat:'Bosques y otros hábitats asiáticos.',
    diet:'Carnívoro.',
    behavior:'Es generalmente solitario y territorial.'
  },
  'Mono':{
    type:'Mamífero',scientificName:UNKNOWN,family:UNKNOWN,
    originHabitat:'Bosques y selvas, según la especie.',
    diet:'Variable según la especie.',
    behavior:'Muchas especies son sociales y arborícolas.'
  },
  'Zorro':{
    type:'Mamífero',scientificName:UNKNOWN,family:'Canidae',
    originHabitat:'Bosques, praderas y otros ambientes.',
    diet:'Omnívoro.',
    behavior:'Suele ser cauteloso y adaptable.'
  },
  'Lobo':{
    type:'Mamífero',scientificName:'Canis lupus',
    family:'Canidae',originHabitat:'Bosques, tundras y praderas.',
    diet:'Carnívoro.',
    behavior:'Es social y puede vivir en manadas.'
  },
  'Venado':{
    type:'Mamífero',scientificName:UNKNOWN,family:'Cervidae',
    originHabitat:'Bosques y pastizales.',
    diet:'Herbívoro.',
    behavior:'Suele ser cauteloso y puede vivir en grupos.'
  },
  'Cerdo':{
    type:'Mamífero',scientificName:'Sus scrofa domesticus',
    family:'Suidae',originHabitat:'Granjas y entornos domésticos.',
    diet:'Omnívoro.',
    behavior:'Es social y tiene un olfato desarrollado.'
  },
  'Pato':{
    type:'Ave',scientificName:UNKNOWN,family:'Anatidae',
    originHabitat:'Lagos, ríos y humedales.',
    diet:'Variable según la especie.',
    behavior:'Suele permanecer cerca del agua.'
  }
}

export function getAnimalKnowledge(name){
  return ANIMAL_KNOWLEDGE[name]||null
}
