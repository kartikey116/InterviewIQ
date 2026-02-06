import service from './auth.service.js';

export const registerController = async(req, res) => {
    try {
        const user = await service.register(req.body);
        res.status(201).json({id: user.id, email: user.email });
    } catch (error) {
        res.status(400).json({error: error.message});
    }
};

export const loginController = async(req, res) => {
    try {
        const token = await service.login(req.body);
        res.status(200).json({accessToken:accessToken});
    } catch (error) {
        res.status(400).json({error: error.message});
    }
};