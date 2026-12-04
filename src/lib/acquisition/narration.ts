export interface AcquisitionNarration {
  script: string;
  src: string | null;
}

export const ACQUISITION_NARRATIONS: Record<string, AcquisitionNarration> = {
  welcome: {
    script: 'Présentez-nous votre mariage. Quelques réponses suffisent pour préparer une estimation et vous recontacter si vous le souhaitez. Vous pourrez compléter les détails de conception à votre rythme.',
    src: null,
  },
  route: {
    script: 'Que votre événement soit déjà organisé ou encore en préparation, transmettez-nous les informations dont vous disposez. Notre équipe vous accompagnera pour la suite.',
    src: null,
  },
  quantity: {
    script: 'Un nombre approximatif suffit pour établir une première estimation. Les confirmations de présence vous aideront ensuite à préparer votre réception.',
    src: null,
  },
  price: {
    script: 'Pour quarante centimes de dollar par invitation, bénéficiez d’une conception personnalisée, de la confirmation de présence, de la gestion des tables, de la localisation GPS et du contrôle des invités par QR code. Un couple représente une seule invitation.',
    src: null,
  },
  venues: {
    script: 'Évitez les appels répétitifs pour demander le chemin ou les horaires. Vos invités retrouveront le programme et la localisation des cérémonies directement sur leur téléphone.',
    src: null,
  },
  personalization: {
    script: 'Choisissez le style qui vous ressemble. Notre concepteur pourra intégrer vos photos et votre musique pour créer une invitation à l’image de votre événement.',
    src: null,
  },
  guests: {
    script: 'Chaque invité peut recevoir une invitation à son nom, connaître sa table et présenter son QR code à l’accueil. Vous gardez ainsi une meilleure maîtrise de votre réception.',
    src: null,
  },
  contact: {
    script: 'Votre demande ne vaut pas commande. Un concepteur Eventia vous contactera pour discuter de votre projet et vous expliquer les prochaines étapes.',
    src: null,
  },
};
