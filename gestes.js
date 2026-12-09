// TD 4bis : trier des formes avec la main
// À compléter en suivant les étapes de l'énoncé.
//
// Éléments de la page : demarrer, voirCamera, voirPoints, etat, video, calque,
//                       ips, duree, ecart, doigts, geste, score, message

import { SIMULATION, demarrerCameraSimulee, creerDetecteurSimule } from './simulation.js';
import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';
const video = document.getElementById('video');
const calque = document.getElementById('calque');
const ctx = calque.getContext('2d');
const W = calque.width, H = calque.height;          // 1280 x 720
const etat = document.getElementById('etat');
const demarrer = document.getElementById('demarrer')
const voirCamera = document.getElementById('voirCamera');
const voirPoints = document.getElementById('voirPoints');
const duree = document.getElementById('duree');
const ips = document.getElementById('ips');
const ecartHTML = document.getElementById('ecart');
const doigtsHTML = document.getElementById('doigts');
const gesteHTML = document.getElementById('geste');
const ENTREE_PINCE = 0.35; 
const SORTIE_PINCE = 0.5;
const STABILITE = 3;
let detecteur;
let aspect = 16 / 9;
let geste = 'aucun';
let candidat = 'aucun';
let compte = 0;


// Étape 1 : la caméra

export async function demarrerCamera() {
    if (SIMULATION) {
        await demarrerCameraSimulee(video);
    } else {
        video.srcObject = await navigator.mediaDevices.getUserMedia({
            video: { width: 1280, height: 720 },   // résolution souhaitée
            audio: false,
        });
        await video.play();
    }
    return video.videoWidth / video.videoHeight;
}

//demarrer.addEventListener('click', async function () {
//    try {
//        demarrer.setAttribute("disabled", true);
//        let aspect = await demarrerCamera();
//        print(aspect);
//        video.requestVideoFrameCallback(boucle);
//    }catch(err){
//        etat.innerHTML = err.message
//   }
//})

voirCamera.addEventListener('change', function () {
    video.hidden = !voirCamera.checked;
});


// Étape 2 : le modèle MediaPipe

async function chargerModele() {
    if (SIMULATION) {
        return creerDetecteurSimule();
    }

    const moteur = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm'
    );

    const detecteur = await HandLandmarker.createFromOptions(moteur, {
        baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
    });

    return detecteur;
}

demarrer.addEventListener('click', async function () {
    try {
        demarrer.setAttribute("disabled", true);
        etat.textContent = "Chargement du modèle…";
        detecteur = await chargerModele();
        etat.textContent = "Démarrage de la caméra…";
        aspect = await demarrerCamera();
        console.log(aspect);
        etat.textContent = "Caméra démarrée !";
        video.requestVideoFrameCallback(boucle);

    } catch (err) {
        etat.textContent = "Erreur : " + err.message;
        demarrer.removeAttribute("disabled");
    }
});

// Étape 3 : la boucle et le dessin de la main

function versEcran(p) {
    return {
        x: (1 - p.x) * W,
        y: p.y * H
    };
}

const SEGMENTS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]
];

function dessinerMain(points, couleur) {
    ctx.strokeStyle = couleur;
    ctx.lineWidth = 3;

    for (const [i, j] of SEGMENTS) {
        const a = versEcran(points[i]);
        const b = versEcran(points[j]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
    }
    ctx.fillStyle = 'white';

    for (const p of points) {
        const pos = versEcran(p);

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 4, 0, Math.PI * 2);
        ctx.fill();
    }
}

let derniereSeconde = performance.now();
let compteurImages = 0;


function boucle(maintenant) {

    const debut = performance.now();
    const res = detecteur.detectForVideo(video, maintenant);
    const fin = performance.now();
    duree.textContent = (fin - debut).toFixed(2) + " ms";
    ctx.clearRect(0, 0, W, H);
    const points = res.landmarks[0];

    if (points) {
        if (voirPoints.checked) {
            dessinerMain(points, 'lime');
        }

        const m = mesurer(points);

        ecartHTML.textContent = m.ecart.toFixed(2);
        doigtsHTML.textContent = m.nbTendus;
        const brut = classer(m, geste === 'pincement');
        majGeste(brut);
        console.log("Écart pouce-index :", m.ecart);
        console.log("Index éloigné :", m.indexLoin);

    } else {
        ecartHTML.textContent = "-";
        doigtsHTML.textContent = "-";
        geste = 'aucune';
        candidat = 'aucune';
        compte = 0;
    }
    gesteHTML.textContent = geste;
    gesteHTML.className = `pastille ${geste}`;
    compteurImages++;

    if (maintenant - derniereSeconde >= 1000) {
        ips.textContent = compteurImages;
        compteurImages = 0;
        derniereSeconde = maintenant;
    }
    video.requestVideoFrameCallback(boucle);
}


// Étape 4 : mesurer la main

const dist = (a, b) => Math.hypot(
    (a.x - b.x) * aspect,
    a.y - b.y
);

const tailleMain = (p) => dist(p[0], p[9]);

function doigtTendu(p, bout, milieu) {
    return dist(p[bout], p[0]) >
        dist(p[milieu], p[0]) * 1.1;
}

function mesurer(p) {

    // Ecart pouce-index
    const ecart = dist(p[4], p[8]) / tailleMain(p);

    const doigts = [[8, 6], [12, 10], [16, 14], [20, 18]];

    const nbTendus = doigts
        .map(([bout, milieu]) => doigtTendu(p, bout, milieu))
        .filter(Boolean).length;
    const indexLoin =
        dist(p[8], p[0]) > dist(p[5], p[0]) * 1.15;

    return { ecart, nbTendus, indexLoin };
}


// Étape 5 : reconnaître le geste


function classer(m, pinceAvant) {
    const seuil = pinceAvant ? SORTIE_PINCE : ENTREE_PINCE;

    if (m.indexLoin && m.ecart < seuil) {
        return 'pincement';
    }
    if (m.nbTendus === 0) {
        return 'poing';
    }
    if (m.nbTendus >= 3) {
        return 'ouverte';
    }

    return 'autre';
}

function majGeste(brut) {
    if (brut === geste) {
        compte = 0;
    } else {
        if (brut === candidat) {
            compte++;
        } else {
            candidat = brut;
            compte = 1;
        }
        if (compte >= STABILITE) {
            geste = brut;
            compte = 0;
        }
    }
}

// Étape 6 : le curseur

// Étape 7 : attraper, déplacer, déposer

// Étape 8 : les zones et le score

// Étape 9 : poing maintenu une seconde
